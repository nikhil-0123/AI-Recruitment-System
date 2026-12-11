from __future__ import annotations

import asyncio
import traceback
import uuid
from typing import Any

from app.core.logging import get_logger
from app.tasks.celery_app import celery_app

logger = get_logger(__name__)

_BASE_RETRY_BACKOFF_SECONDS = 30


def _resolve_task_id(module_task: Any, bound_self: Any) -> str | None:
    module_req = getattr(module_task, "request", None)
    if module_req is not None and getattr(module_req, "id", None) is not None:
        return str(module_req.id)
    self_req = getattr(bound_self, "request", None)
    if self_req is not None and getattr(self_req, "id", None) is not None:
        return str(self_req.id)
    return None


def _get_retry_state(bound_self: Any) -> tuple[int, int]:
    req = getattr(bound_self, "request", None)
    retries = int(getattr(req, "retries", 0) or 0)
    max_retries = int(getattr(bound_self, "max_retries", 0) or 0)
    return retries, max_retries


def _compute_backoff_seconds(retries: int) -> int:
    return int(_BASE_RETRY_BACKOFF_SECONDS * (2**retries))


if celery_app is not None:
    from celery.exceptions import Retry

    @celery_app.task(name="app.tasks.generate_ranking", bind=True, max_retries=2)
    def generate_ranking_task(self: Any, async_job_id: str, job_id: str) -> dict[str, Any]:
        from sqlalchemy import func

        from app.db.database import get_db_context
        from app.models.async_job import AsyncJob
        from app.services.ranking_service import RankingService

        async def _run() -> dict[str, Any]:
            retries, max_retries = _get_retry_state(self)
            task_id = _resolve_task_id(generate_ranking_task, self)
            async with get_db_context() as db:
                job = await db.get(AsyncJob, async_job_id)
                if job:
                    job.status = "STARTED"
                    job.attempts = retries + 1
                    job.started_at = func.now()  # type: ignore
                    job.celery_task_id = task_id
                    await db.flush()

                ranking_service = RankingService()
                try:
                    await ranking_service.generate_ranking(db, uuid.UUID(job_id))
                    if job:
                        job.status = "COMPLETED"
                        job.completed_at = func.now()  # type: ignore
                        job.result_json = {"message": "ranking_complete"}
                        await db.flush()
                    return {"status": "completed"}
                except Exception as exc:
                    if retries < max_retries:
                        countdown = _compute_backoff_seconds(retries)
                        if job:
                            job.status = "RETRYING"
                            job.attempts = retries + 1
                            job.error_message = str(exc)
                            await db.flush()
                        logger.warning(
                            "job_retry_scheduled",
                            job_id=async_job_id,
                            job_type="ranking_generate",
                            attempt=retries + 1,
                            countdown=countdown,
                            error=str(exc),
                        )
                        try:
                            self.retry(exc=exc, countdown=countdown)
                        except Retry:
                            raise
                        except Exception:
                            pass

                    logger.error("generate_ranking_failed", job_id=async_job_id, error=str(exc))
                    if job:
                        job.status = "FAILED"
                        job.attempts = retries + 1
                        job.error_message = str(exc)
                        await db.flush()
                    raise

        return asyncio.get_event_loop().run_until_complete(_run())

    @celery_app.task(name="app.tasks.parse_resume", bind=True, max_retries=2)
    def parse_resume_task(self: Any, async_job_id: str, resume_id: str) -> dict[str, Any]:
        from ai_engine.extractors.contact_extractor import ContactExtractor
        from ai_engine.extractors.profile_extractor import ProfileExtractor
        from ai_engine.extractors.skill_extractor import SkillExtractor
        from ai_engine.parsers.base_parser import BaseParser
        from ai_engine.parsers.docx_parser import DocxParser
        from ai_engine.parsers.pdf_parser import PdfParser
        from app.db.database import get_db_context
        from app.services.async_job_service import AsyncJobService
        from app.services.candidate_service import CandidateService
        from app.services.embedding_service import EmbeddingService
        from app.services.resume_service import ResumeService
        from app.services.storage_service import get_storage_service

        async def _run() -> dict[str, Any]:
            retries, max_retries = _get_retry_state(self)
            task_id = _resolve_task_id(parse_resume_task, self)
            async with get_db_context() as db:
                job_svc = AsyncJobService()
                resume_svc = ResumeService()
                candidate_svc = CandidateService()

                try:
                    job = await job_svc.get_job(db, async_job_id)
                except Exception:
                    return {"status": "job_not_found"}

                if job.status == "COMPLETED":
                    return {"status": "already_completed"}

                job.attempts = retries + 1
                await job_svc.update_job(
                    db,
                    job_id=async_job_id,
                    status="STARTED",
                    celery_task_id=task_id,
                )

                try:
                    resume = await resume_svc.get_resume(db, uuid.UUID(resume_id))
                except Exception:
                    await job_svc.update_job(db, async_job_id, status="FAILED", error_message="Resume not found")
                    return {"status": "failed", "error": "Resume not found"}

                if resume.parsing_status == "COMPLETED":
                    await job_svc.update_job(
                        db,
                        async_job_id,
                        status="COMPLETED",
                        result_json={"message": "resume already parsed"},
                    )
                    return {"status": "already_completed"}

                storage_service = get_storage_service()

                try:
                    # 1. Load file
                    file_obj = await storage_service.get_file(str(resume.file_url))

                    # 2. Select Parser
                    text = ""
                    with file_obj:
                        parser: BaseParser
                        if resume.file_type == "application/pdf" or (
                            resume.file_name and resume.file_name.lower().endswith(".pdf")
                        ):
                            parser = PdfParser()
                        elif resume.file_type in [
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                            "application/msword",
                        ] or (resume.file_name and resume.file_name.lower().endswith(".docx")):
                            parser = DocxParser()
                        else:
                            raise ValueError(f"Unsupported file type: {resume.file_type}")

                        text = parser.parse(file_obj)

                    # 3. Extractors
                    contact_extractor = ContactExtractor()
                    skill_extractor = SkillExtractor()
                    profile_extractor = ProfileExtractor()

                    contacts = contact_extractor.extract(text)
                    if hasattr(skill_extractor, "extract_with_categories"):
                        categorized_skills = skill_extractor.extract_with_categories(text)
                        skills = [item["skill"] for item in categorized_skills]
                        skill_categories = {
                            item["skill"]: item["category"] for item in categorized_skills
                        }
                    else:
                        skills = skill_extractor.extract(text)
                        skill_categories = {}

                    profile = profile_extractor.extract(text)
                    profile_summary = {
                        "projects": profile.get("projects", []),
                        "certifications": profile.get("certifications", []),
                        "experience_years": profile.get("experience_years"),
                        "education": profile.get("education"),
                    }

                    # 4. Update Candidate using Service
                    await candidate_svc.update_candidate_from_parsing(
                        db,
                        candidate_id=resume.candidate_id,
                        contacts=contacts,
                        skills=skills,
                        experience_years=profile.get("experience_years"),
                        education=profile.get("education"),
                        skill_categories=skill_categories,
                    )

                    # 5. Generate Candidate Embedding (non-fatal)
                    try:
                        await EmbeddingService().generate_candidate_embedding(
                            db,
                            resume.candidate_id,
                            text,
                            regenerate=True,
                        )
                    except Exception as emb_exc:
                        logger.warning(
                            "candidate_embedding_generation_failed",
                            candidate_id=str(resume.candidate_id),
                            resume_id=resume_id,
                            error=str(emb_exc),
                        )

                    # 6. Update Statuses using Services
                    await resume_svc.update_resume_status(db, resume.id, status="COMPLETED")

                    await job_svc.update_job(
                        db,
                        async_job_id,
                        status="COMPLETED",
                        result_json={
                            "contacts": contacts,
                            "skills": skills,
                            "profile": profile_summary,
                        },
                    )

                    return {"status": "completed"}

                except ValueError as exc:
                    logger.error("parse_resume_failed", resume_id=resume_id, error=str(exc))
                    await resume_svc.update_resume_status(db, resume.id, status="FAILED")
                    await job_svc.update_job(
                        db,
                        async_job_id,
                        status="FAILED",
                        error_message=traceback.format_exc(),
                    )
                    return {"status": "failed", "error": str(exc)}
                except Exception as exc:
                    if retries < max_retries:
                        countdown = _compute_backoff_seconds(retries)
                        job.attempts = retries + 1
                        await job_svc.update_job(
                            db,
                            async_job_id,
                            status="RETRYING",
                            error_message=str(exc),
                        )
                        logger.warning(
                            "job_retry_scheduled",
                            job_id=async_job_id,
                            job_type="resume_parse",
                            attempt=retries + 1,
                            countdown=countdown,
                            error=str(exc),
                        )
                        try:
                            self.retry(exc=exc, countdown=countdown)
                        except Retry:
                            raise
                        except Exception:
                            pass

                    logger.error("parse_resume_failed", resume_id=resume_id, error=str(exc))
                    await resume_svc.update_resume_status(db, resume.id, status="FAILED")
                    await job_svc.update_job(
                        db,
                        async_job_id,
                        status="FAILED",
                        error_message=traceback.format_exc(),
                    )
                    return {"status": "failed", "error": str(exc)}

        return asyncio.get_event_loop().run_until_complete(_run())

    @celery_app.task(name="app.tasks.generate_ai_artifacts", bind=True, max_retries=3)
    def generate_ai_artifacts_task(
        self: Any,
        async_job_id: str,
        candidate_id: str,
        job_id: str,
    ) -> dict[str, Any]:
        from app.db.database import get_db_context
        from app.services.ai_pipeline_service import AIPipelineService
        from app.services.async_job_service import AsyncJobService

        async def _run() -> dict[str, Any]:
            retries, max_retries = _get_retry_state(self)
            task_id = _resolve_task_id(generate_ai_artifacts_task, self)
            async with get_db_context() as db:
                job_svc = AsyncJobService()

                try:
                    job = await job_svc.get_job(db, async_job_id)
                except Exception:
                    return {"status": "job_not_found"}

                if job.status == "COMPLETED":
                    return {"status": "already_completed"}

                job.attempts = retries + 1
                await job_svc.update_job(
                    db,
                    job_id=async_job_id,
                    status="STARTED",
                    celery_task_id=task_id,
                )

                pipeline_svc = AIPipelineService()
                try:
                    result = await pipeline_svc.execute_pipeline(
                        db,
                        async_job_id=async_job_id,
                        candidate_id=uuid.UUID(candidate_id),
                        job_id=uuid.UUID(job_id),
                    )
                    return {"status": "completed", "result": result}
                except Exception as exc:
                    if retries < max_retries:
                        countdown = _compute_backoff_seconds(retries)
                        job.attempts = retries + 1
                        await job_svc.update_job(
                            db,
                            async_job_id,
                            status="RETRYING",
                            error_message=str(exc),
                        )
                        logger.warning(
                            "job_retry_scheduled",
                            job_id=async_job_id,
                            job_type="ai_generation",
                            attempt=retries + 1,
                            countdown=countdown,
                            error=str(exc),
                        )
                        try:
                            self.retry(exc=exc, countdown=countdown)
                        except Retry:
                            raise
                        except Exception:
                            pass

                    logger.error("generate_ai_artifacts_failed", async_job_id=async_job_id, error=str(exc))
                    await job_svc.update_job(
                        db,
                        async_job_id,
                        status="FAILED",
                        error_message=str(exc),
                    )
                    return {"status": "failed", "error": str(exc)}

        return asyncio.get_event_loop().run_until_complete(_run())

    @celery_app.task(
        name="app.tasks.generate_report",
        bind=True,
        max_retries=2,
        queue="exports",
    )
    def generate_report_task(self: Any, async_job_id: str, report_id: str) -> dict[str, Any]:
        from sqlalchemy import func

        from app.db.database import get_db_context
        from app.models.async_job import AsyncJob
        from app.services.report_service import ReportService

        async def _run() -> dict[str, Any]:
            retries, max_retries = _get_retry_state(self)
            task_id = _resolve_task_id(generate_report_task, self)
            async with get_db_context() as db:
                job = await db.get(AsyncJob, async_job_id)
                if job:
                    job.status = "STARTED"
                    job.attempts = retries + 1
                    job.started_at = func.now()  # type: ignore
                    job.celery_task_id = task_id
                    await db.flush()

                report_service = ReportService()
                try:
                    report = await report_service.generate_report(db, uuid.UUID(report_id))
                    if job:
                        job.status = "COMPLETED"
                        job.completed_at = func.now()  # type: ignore
                        job.result_json = {
                            "report_id": str(report.id),
                            "file_url": report.file_url,
                            "status": report.status,
                        }
                        await db.flush()
                    return {
                        "status": "completed",
                        "report_id": str(report.id),
                        "file_url": report.file_url,
                    }
                except Exception as exc:
                    if retries < max_retries:
                        countdown = _compute_backoff_seconds(retries)
                        if job:
                            job.status = "RETRYING"
                            job.attempts = retries + 1
                            job.error_message = str(exc)
                            await db.flush()
                        logger.warning(
                            "job_retry_scheduled",
                            job_id=async_job_id,
                            job_type="report_generate",
                            attempt=retries + 1,
                            countdown=countdown,
                            error=str(exc),
                        )
                        try:
                            self.retry(exc=exc, countdown=countdown)
                        except Retry:
                            raise
                        except Exception:
                            pass

                    logger.error(
                        "generate_report_failed",
                        job_id=async_job_id,
                        report_id=report_id,
                        error=str(exc),
                    )
                    if job:
                        job.status = "FAILED"
                        job.attempts = retries + 1
                        job.error_message = str(exc)
                        await db.flush()
                    raise

        return asyncio.get_event_loop().run_until_complete(_run())

else:
    def generate_ranking_task(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise RuntimeError("Celery is not configured.")

    def parse_resume_task(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise RuntimeError("Celery is not configured.")

    def generate_ai_artifacts_task(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise RuntimeError("Celery is not configured.")

    def generate_report_task(*args: Any, **kwargs: Any) -> dict[str, Any]:
        raise RuntimeError("Celery is not configured.")
