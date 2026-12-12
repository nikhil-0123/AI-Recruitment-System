from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, require_roles
from app.core.enums import UserRole
from app.core.exceptions import (
    ARASBaseException,
    NotFoundError as CoreNotFoundError,
    ValidationError as CoreValidationError,
)
from app.core.logging import get_logger
from app.db.database import get_db
from app.models.user import User
from app.repositories.exceptions import NotFoundError as RepoNotFoundError
from app.services.async_job_service import AsyncJobService
from app.services.audit_log_service import AuditLogService
from app.services.report_service import REPORT_CONTENT_TYPES, ReportService
from app.tasks.celery_app import celery_app
from app.tasks.tasks import generate_report_task

logger = get_logger(__name__)
router = APIRouter(prefix="/reports", tags=["Reports"])


class ReportCreateResponse(BaseModel):
    report_id: UUID
    job_id: UUID
    async_job_id: str
    report_type: str
    status: str


class ReportResponse(BaseModel):
    id: UUID
    recruiter_id: UUID
    job_id: UUID | None = None
    report_type: str
    status: str
    file_url: str | None = None
    generated_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


def get_report_service() -> ReportService:
    return ReportService()


def get_async_job_service() -> AsyncJobService:
    return AsyncJobService()


async def _enqueue_report_generation(
    *,
    job_id: UUID,
    report_type: str,
    db: AsyncSession,
    current_user: User,
    report_service: ReportService,
    async_job_service: AsyncJobService,
    audit_service: AuditLogService,
) -> ReportCreateResponse:
    try:
        report = await report_service.create_report_record(
            db,
            recruiter_id=current_user.id,
            job_id=job_id,
            report_type=report_type,
        )
    except (RepoNotFoundError, CoreNotFoundError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message) from exc
    except CoreValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=exc.message,
        ) from exc

    async_job = await async_job_service.create_job(
        db,
        {
            "job_type": "report_generate",
            "entity_type": "report",
            "entity_id": str(report.id),
            "status": "PENDING",
            "requested_by": str(current_user.id),
            "payload_json": {
                "report_id": str(report.id),
                "job_id": str(job_id),
                "report_type": report.report_type,
            },
        },
    )

    await audit_service.record_event(
        db,
        action="GENERATE_REPORT",
        entity_type="report",
        user_id=current_user.id,
        entity_id=report.id,
    )

    if celery_app is not None:
        await db.commit()
        celery_result = generate_report_task.apply_async(
            args=[str(async_job.id), str(report.id)],
            queue="exports",
        )
        celery_task_id = getattr(celery_result, "id", None)
        await async_job_service.update_job(
            db,
            async_job.id,
            status="QUEUED",
            celery_task_id=str(celery_task_id) if celery_task_id is not None else None,
        )
        return ReportCreateResponse(
            report_id=report.id,
            job_id=job_id,
            async_job_id=str(async_job.id),
            report_type=report.report_type,
            status="QUEUED",
        )

    # Fallback when Celery is unavailable: execute inline and mark AsyncJob accordingly.
    try:
        completed_report = await report_service.generate_report(db, report.id)
    except Exception as exc:
        await async_job_service.update_job(
            db,
            async_job.id,
            status="FAILED",
            error_message=str(exc),
        )
        raise

    await async_job_service.update_job(
        db,
        async_job.id,
        status="COMPLETED",
        result_json={
            "report_id": str(completed_report.id),
            "file_url": completed_report.file_url,
            "status": completed_report.status,
        },
    )
    return ReportCreateResponse(
        report_id=completed_report.id,
        job_id=job_id,
        async_job_id=str(async_job.id),
        report_type=completed_report.report_type,
        status=completed_report.status,
    )


@router.post(
    "/pdf/{job_id}",
    response_model=ReportCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def generate_pdf_report(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    report_service: ReportService = Depends(get_report_service),
    async_job_service: AsyncJobService = Depends(get_async_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> ReportCreateResponse:
    return await _enqueue_report_generation(
        job_id=job_id,
        report_type="pdf",
        db=db,
        current_user=current_user,
        report_service=report_service,
        async_job_service=async_job_service,
        audit_service=audit_service,
    )


@router.post(
    "/csv/{job_id}",
    response_model=ReportCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def generate_csv_report(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    report_service: ReportService = Depends(get_report_service),
    async_job_service: AsyncJobService = Depends(get_async_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> ReportCreateResponse:
    return await _enqueue_report_generation(
        job_id=job_id,
        report_type="csv",
        db=db,
        current_user=current_user,
        report_service=report_service,
        async_job_service=async_job_service,
        audit_service=audit_service,
    )


@router.post(
    "/xlsx/{job_id}",
    response_model=ReportCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
)
async def generate_xlsx_report(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    report_service: ReportService = Depends(get_report_service),
    async_job_service: AsyncJobService = Depends(get_async_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> ReportCreateResponse:
    return await _enqueue_report_generation(
        job_id=job_id,
        report_type="xlsx",
        db=db,
        current_user=current_user,
        report_service=report_service,
        async_job_service=async_job_service,
        audit_service=audit_service,
    )


@router.get("", response_model=list[ReportResponse], status_code=status.HTTP_200_OK)
async def list_reports(
    job_id: UUID | None = Query(None, description="Filter reports by job ID"),
    limit: int = Query(50, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    report_service: ReportService = Depends(get_report_service),
) -> list[ReportResponse]:
    reports = await report_service.list_reports(
        db,
        current_user,
        job_id=job_id,
        limit=limit,
        offset=offset,
    )
    return [ReportResponse.model_validate(item) for item in reports]


@router.get("/download/{report_id}", status_code=status.HTTP_200_OK)
async def download_report(
    report_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    report_service: ReportService = Depends(get_report_service),
) -> StreamingResponse:
    try:
        report, file_obj = await report_service.get_report_for_download(
            db,
            report_id=report_id,
            current_user=current_user,
        )
    except (RepoNotFoundError, CoreNotFoundError, FileNotFoundError) as exc:
        detail = exc.message if hasattr(exc, "message") else str(exc)
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=detail) from exc
    except ARASBaseException as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

    ext = report.report_type.strip().lower()
    media_type = REPORT_CONTENT_TYPES.get(ext, "application/octet-stream")
    filename = f"report_{report.id}.{ext}"

    def _iter_file() -> Iterator[bytes]:
        try:
            while True:
                chunk = file_obj.read(65536)
                if not chunk:
                    break
                yield chunk
        finally:
            file_obj.close()

    return StreamingResponse(
        _iter_file(),
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
