from __future__ import annotations

from datetime import datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, require_roles
from app.core.enums import UserRole
from app.core.logging import get_logger
from app.db.database import get_db
from app.models.user import User
from app.repositories.exceptions import NotFoundError
from app.services.audit_log_service import AuditLogService
from app.services.job_analysis_service import JobAnalysisService
from app.services.job_service import JobService

logger = get_logger(__name__)
router = APIRouter(prefix="/jobs", tags=["Jobs"])


class JobCreateRequest(BaseModel):
    title: str = Field(..., json_schema_extra={"example": "Backend Developer"})
    description: str = Field(..., json_schema_extra={"example": "FastAPI developer with PostgreSQL experience"})
    recruiter_id: UUID | None = None
    experience_required: int | None = Field(None, json_schema_extra={"example": 2})
    education_required: str | None = Field(None, json_schema_extra={"example": "Bachelor Degree"})
    status: str | None = Field(None, json_schema_extra={"example": "draft"})


class JobUpdateRequest(BaseModel):
    title: str | None = Field(None, json_schema_extra={"example": "Backend Engineer"})
    description: str | None = Field(None, json_schema_extra={"example": "Build REST APIs"})
    experience_required: int | None = Field(None, json_schema_extra={"example": 3})
    education_required: str | None = Field(None, json_schema_extra={"example": "Bachelor Degree"})
    status: str | None = Field(None, json_schema_extra={"example": "published"})


class JobResponse(BaseModel):
    id: UUID
    recruiter_id: UUID
    title: str
    description: str
    experience_required: int | None = None
    education_required: str | None = None
    status: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class JobCreateResponse(BaseModel):
    job_id: UUID
    status: str


class JobAnalysisResponse(BaseModel):
    job_id: UUID
    skills: list[str]
    skill_count: int


def get_job_service() -> JobService:
    return JobService()


def get_job_analysis_service() -> JobAnalysisService:
    return JobAnalysisService()


@router.post("", response_model=JobCreateResponse, status_code=status.HTTP_201_CREATED)
async def create_job(
    payload: JobCreateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: JobService = Depends(get_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> JobCreateResponse:
    if (
        payload.recruiter_id is not None
        and payload.recruiter_id != current_user.id
        and current_user.role.lower() != UserRole.ADMIN.value
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions",
        )

    effective_recruiter_id = payload.recruiter_id or current_user.id
    logger.info("create_job_request_received", recruiter_id=str(effective_recruiter_id))
    job_data = payload.model_dump(exclude_none=True)
    job_data["recruiter_id"] = effective_recruiter_id

    try:
        job = await service.create_job(db, job_data)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    await audit_service.record_event(
        db,
        action="CREATE_JOB",
        entity_type="job",
        user_id=current_user.id,
        entity_id=job.id,
    )
    return JobCreateResponse(job_id=job.id, status="created")


@router.get("", response_model=list[JobResponse], status_code=status.HTTP_200_OK)
async def list_jobs(
    status: str | None = Query(None, description="Filter by job status"),
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    service: JobService = Depends(get_job_service),
) -> list[JobResponse]:
    items, _ = await service.list_jobs(db, status=status, page=page, page_size=page_size)
    return [JobResponse.model_validate(item) for item in items]


@router.get("/{job_id}", response_model=JobResponse, status_code=status.HTTP_200_OK)
async def get_job(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    _current_user: User = Depends(
        require_roles(UserRole.ADMIN, UserRole.RECRUITER, UserRole.HIRING_MANAGER)
    ),
    service: JobService = Depends(get_job_service),
) -> JobResponse:
    try:
        job = await service.get_job(db, job_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)
    return JobResponse.model_validate(job)


@router.put("/{job_id}", response_model=JobResponse, status_code=status.HTTP_200_OK)
async def update_job(
    job_id: UUID,
    payload: JobUpdateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: JobService = Depends(get_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> JobResponse:
    try:
        existing_job = await service.get_job(db, job_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    if (
        existing_job.recruiter_id != current_user.id
        and current_user.role.lower() != UserRole.ADMIN.value
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions",
        )

    try:
        job = await service.update_job(
            db,
            job_id,
            {k: v for k, v in payload.model_dump(exclude_none=True).items() if v is not None},
        )
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    await audit_service.record_event(
        db,
        action="UPDATE_JOB",
        entity_type="job",
        user_id=current_user.id,
        entity_id=job.id,
    )
    return JobResponse.model_validate(job)


@router.delete("/{job_id}", status_code=status.HTTP_200_OK)
async def delete_job(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    service: JobService = Depends(get_job_service),
    audit_service: AuditLogService = Depends(get_audit_log_service),
) -> dict[str, str]:
    try:
        existing_job = await service.get_job(db, job_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    if (
        existing_job.recruiter_id != current_user.id
        and current_user.role.lower() != UserRole.ADMIN.value
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Insufficient permissions",
        )

    try:
        await service.delete_job(db, job_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    await audit_service.record_event(
        db,
        action="DELETE_JOB",
        entity_type="job",
        user_id=current_user.id,
        entity_id=job_id,
    )
    return {"job_id": str(job_id), "status": "deleted"}


@router.post(
    "/{job_id}/analyze",
    response_model=JobAnalysisResponse,
    status_code=status.HTTP_200_OK,
)
async def analyze_job_description(
    job_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_roles(UserRole.ADMIN, UserRole.RECRUITER)),
    job_service: JobService = Depends(get_job_service),
    analysis_service: JobAnalysisService = Depends(get_job_analysis_service),
) -> JobAnalysisResponse:
    try:
        job = await job_service.get_job(db, job_id)
    except NotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=exc.message)

    if job.recruiter_id != current_user.id and current_user.role.lower() != UserRole.ADMIN.value:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found")

    skills = await analysis_service.analyze_job(db, job)
    return JobAnalysisResponse(job_id=job.id, skills=skills, skill_count=len(skills))
