from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status, UploadFile, File, Form, BackgroundTasks
from pydantic import BaseModel, ConfigDict
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, require_roles
from app.core.enums import UserRole
from app.core.logging import get_logger
from app.core.rate_limit import upload_rate_limiter
from app.db.database import get_db
from app.models.user import User
from app.repositories.exceptions import NotFoundError
from app.services.async_job_service import AsyncJobService
from app.services.audit_log_service import AuditLogService
from app.services.resume_service import ResumeService
from app.services.storage_service import StorageBackend, get_storage_service
from app.tasks.tasks import parse_resume_task

logger = get_logger(__name__)
router = APIRouter(prefix="/resumes", tags=["Resumes"])


class ResumeResponse(BaseModel):
    id: UUID
    candidate_id: UUID
    file_name: str
    file_url: str | None = None
    file_type: str | None = None
    file_size: int | None = None
    parsing_status: str
    uploaded_at: datetime
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class ResumeCreateResponse(BaseModel):
    resume_id: UUID
    status: str


class BulkUploadSkippedItem(BaseModel):
    file_name: str
    error: str


class BulkResumeUploadResponse(BaseModel):
    parent_job_id: str
    queued_count: int
    skipped: list[BulkUploadSkippedItem]
    resume_ids: list[UUID]


class ResumeDeleteResponse(BaseModel):
    resume_id: UUID
    status: str


def get_resume_service() -> ResumeService:
    return ResumeService()


def get_async_job_service() -> AsyncJobService:
    return AsyncJobService()


ALLOWED_MIME_TYPES = ["application/pdf", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"]
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
MAX_BULK_FILES = 100


@router.post(
    "/upload",
    response_model=ResumeCreateResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(upload_rate_limiter)],
)
async def upload_resume(
    background_tasks: BackgroundTasks,
    candidate_id: UUID = Form(...),
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    resume_service: ResumeService = Depends(get_resume_service),
    storage_service: StorageBackend = Depends(get_storage_service),
    async_job_service: AsyncJobService = Depends(get_async_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> ResumeCreateResponse:
    logger.info("upload_resume_request_received", candidate_id=str(candidate_id), file_name=file.filename)
    
    if file.content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type. Allowed types: {ALLOWED_MIME_TYPES}"
        )
        
    file.file.seek(0, 2)
    file_size = file.file.tell()
    file.file.seek(0)
    
    if file_size > MAX_FILE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File size exceeds maximum allowed size of {MAX_FILE_SIZE} bytes"
        )

    # Persist file
    file_url = await storage_service.save_file(file.filename or "resume.pdf", file.file)
    
    # Create DB record
    resume_data = {
        "candidate_id": str(candidate_id),
        "file_name": file.filename or "resume.pdf",
        "file_url": file_url,
        "file_type": file.content_type,
        "file_size": file_size,
        "parsing_status": "PENDING"
    }
    resume = await resume_service.create_resume(db, resume_data)
    
    # Create AsyncJob
    job_data = {
        "job_type": "parse_resume",
        "entity_type": "resume",
        "entity_id": str(resume.id),
        "status": "QUEUED"
    }
    async_job = await async_job_service.create_job(db, job_data)

    await audit_service.record_event(
        db,
        action="UPLOAD_RESUME",
        entity_type="resume",
        user_id=current_user.id,
        entity_id=resume.id,
    )

    # Dispatch to Celery
    background_tasks.add_task(
        parse_resume_task.apply_async,
        args=[str(async_job.id), str(resume.id)],
        queue="ai"
    )
    
    return ResumeCreateResponse(resume_id=resume.id, status="uploaded")


@router.post(
    "/upload-bulk",
    response_model=BulkResumeUploadResponse,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[Depends(upload_rate_limiter)],
)
async def upload_bulk_resumes(
    background_tasks: BackgroundTasks,
    candidate_id: UUID | None = Form(None),
    files: list[UploadFile] = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    resume_service: ResumeService = Depends(get_resume_service),
    storage_service: StorageBackend = Depends(get_storage_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> BulkResumeUploadResponse:
    logger.info(
        "upload_bulk_resumes_request_received",
        candidate_id=str(candidate_id) if candidate_id else None,
        file_count=len(files),
    )

    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one file must be provided.",
        )

    if len(files) > MAX_BULK_FILES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Maximum {MAX_BULK_FILES} files allowed per bulk upload.",
        )

    try:
        result = await resume_service.bulk_upload(
            db,
            files,
            storage_service=storage_service,
            candidate_id=candidate_id,
            requested_by=current_user.id,
            allowed_mime_types=ALLOWED_MIME_TYPES,
            max_file_size=MAX_FILE_SIZE,
            max_files=MAX_BULK_FILES,
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    await audit_service.record_event(
        db,
        action="BULK_UPLOAD_RESUMES",
        entity_type="async_job",
        user_id=current_user.id,
        entity_id=UUID(result.parent_job_id),
    )

    for child_job_id, resume_id_str in result.dispatches:
        background_tasks.add_task(
            parse_resume_task.apply_async,
            args=[child_job_id, resume_id_str],
            queue="ai",
        )

    return BulkResumeUploadResponse(
        parent_job_id=result.parent_job_id,
        queued_count=result.queued_count,
        skipped=[BulkUploadSkippedItem(**item) for item in result.skipped],
        resume_ids=result.resume_ids,
    )


@router.get("", response_model=list[ResumeResponse], status_code=status.HTTP_200_OK)
async def list_resumes(
    candidate_id: UUID | None = Query(None, description="Filter resumes by candidate id"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: ResumeService = Depends(get_resume_service),
) -> list[ResumeResponse]:
    items, _ = await service.list_resumes(db, candidate_id=candidate_id, page=page, page_size=page_size)
    return [ResumeResponse.model_validate(item) for item in items]


@router.get("/{resume_id}", response_model=ResumeResponse, status_code=status.HTTP_200_OK)
async def get_resume(
    resume_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: ResumeService = Depends(get_resume_service),
) -> ResumeResponse:
    try:
        resume = await service.get_resume(db, resume_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)
    return ResumeResponse.model_validate(resume)


@router.delete("/{resume_id}", response_model=ResumeDeleteResponse, status_code=status.HTTP_200_OK)
async def delete_resume(
    resume_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: ResumeService = Depends(get_resume_service),
    storage_service: StorageBackend = Depends(get_storage_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> ResumeDeleteResponse:
    try:
        deleted = await service.delete_resume(db, resume_id, storage_service=storage_service)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    await audit_service.record_event(
        db,
        action="DELETE_RESUME",
        entity_type="resume",
        user_id=current_user.id,
        entity_id=deleted.id,
    )
    return ResumeDeleteResponse(resume_id=deleted.id, status="deleted")
