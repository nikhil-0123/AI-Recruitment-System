from __future__ import annotations

from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from ai_engine.extractors.skill_extractor import SkillExtractor
from app.core.logging import get_logger
from app.models.job import Job
from app.models.job_skill import JobSkill
from app.repositories.job_skill_repository import JobSkillRepository
from app.repositories.skill_repository import SkillRepository
from app.services.embedding_service import EmbeddingService

logger = get_logger(__name__)


class SkillExtractorProtocol(Protocol):
    def extract(self, text: str) -> list[str]: ...


class JobAnalysisService:
    def __init__(
        self,
        skill_extractor: SkillExtractorProtocol | None = None,
        skill_repository: SkillRepository | None = None,
        job_skill_repository: JobSkillRepository | None = None,
        embedding_service: EmbeddingService | None = None,
    ) -> None:
        self.skill_extractor = skill_extractor or SkillExtractor()
        self.skill_repository = skill_repository or SkillRepository()
        self.job_skill_repository = job_skill_repository or JobSkillRepository()
        self.embedding_service = embedding_service or EmbeddingService()

    async def analyze_job(self, db: AsyncSession, job: Job) -> list[str]:
        skills = sorted(set(self.skill_extractor.extract(job.description)))
        existing_associations = await self.job_skill_repository.list_by_job(db, job.id)
        existing_skill_ids = {association.skill_id for association in existing_associations}

        extracted_skill_models = [
            await self.skill_repository.get_or_create(db, skill_name=name)
            for name in skills
        ]
        extracted_skill_ids = {skill.id for skill in extracted_skill_models}

        for association in existing_associations:
            if association.skill_id not in extracted_skill_ids:
                await db.delete(association)

        for skill in extracted_skill_models:
            if skill.id not in existing_skill_ids:
                db.add(JobSkill(job_id=job.id, skill_id=skill.id))

        await db.flush()
        await self._safe_generate_job_embedding(db, job)
        return skills

    async def _safe_generate_job_embedding(self, db: AsyncSession, job: Job) -> None:
        try:
            title = getattr(job, "title", "") or ""
            description = getattr(job, "description", "") or ""
            await self.embedding_service.generate_job_embedding(
                db,
                job.id,
                f"{title}\n{description}",
                regenerate=True,
            )
        except Exception as exc:
            logger.warning(
                "job_analysis_embedding_failed",
                job_id=str(getattr(job, "id", "")),
                error=str(exc),
            )