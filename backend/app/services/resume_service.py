from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any, Sequence
import uuid
from uuid import UUID

from fastapi import UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.async_job import AsyncJob
from app.models.resume import Resume
from app.repositories.async_job_repository import AsyncJobRepository
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.pagination import PageParams
from app.repositories.resume_repository import ResumeRepository
from app.repositories.sort import SortOrder, SortParams
from app.services.storage_service import StorageBackend

DEFAULT_ALLOWED_MIME_TYPES: tuple[str, ...] = (
    "application/pdf",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
)
DEFAULT_MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MB
DEFAULT_MAX_BULK_FILES = 100


@dataclass
class BulkUploadResult:
    parent_job_id: str
    queued_count: int
    skipped: list[dict[str, str]]
    resume_ids: list[UUID]
    dispatches: list[tuple[str, str]]


class ResumeService:
    def __init__(
        self,
        repository: ResumeRepository | None = None,
        candidate_repository: CandidateRepository | None = None,
        async_job_repository: AsyncJobRepository | None = None,
    ) -> None:
        self.repository = repository or ResumeRepository()
        self.candidate_repository = candidate_repository or CandidateRepository()
        self.async_job_repository = async_job_repository or AsyncJobRepository(AsyncJob)

    async def create_resume(self, db: AsyncSession, resume_data: dict[str, Any]) -> Resume:
        sanitized_data = {k: v for k, v in resume_data.items() if v is not None}
        return await self.repository.create(db, sanitized_data)

    async def get_resume(self, db: AsyncSession, resume_id: object) -> Resume:
        return await self.repository.get_by_id_or_raise(db, resume_id)

    async def list_resumes(
        self,
        db: AsyncSession,
        candidate_id: object | None = None,
        page: int = 1,
        page_size: int = 25,
        sort_desc: bool = True,
    ) -> tuple[list[Resume], int]:
        filters = {"candidate_id": candidate_id} if candidate_id is not None else None
        sort_params = SortParams(
            sort_by="uploaded_at",
            sort_order=SortOrder.DESC if sort_desc else SortOrder.ASC,
        )
        page_params = PageParams(page=page, page_size=page_size)
        paginated = await self.repository.list(
            db,
            filters=filters,
            sort_params=sort_params,
            page_params=page_params,
        )
        return paginated.items, paginated.total

    async def update_resume_status(self, db: AsyncSession, resume_id: object, status: str) -> Resume:
        resume = await self.get_resume(db, resume_id)
        return await self.repository.update(db, resume, {"parsing_status": status})

    async def delete_resume(
        self,
        db: AsyncSession,
        resume_id: object,
        *,
        storage_service: StorageBackend | None = None,
    ) -> Resume:
        """Delete a resume's stored file (ignoring missing local files) and DB record."""
        resume = await self.get_resume(db, resume_id)
        if storage_service is not None and resume.file_url:
            try:
                await storage_service.delete_file(resume.file_url)
            except FileNotFoundError:
                pass
        await self.repository.delete(db, resume)
        return resume

    async def bulk_upload(
        self,
        db: AsyncSession,
        files: Sequence[UploadFile],
        *,
        storage_service: StorageBackend,
        candidate_id: UUID | None = None,
        requested_by: UUID | None = None,
        allowed_mime_types: Sequence[str] = DEFAULT_ALLOWED_MIME_TYPES,
        max_file_size: int = DEFAULT_MAX_FILE_SIZE,
        max_files: int = DEFAULT_MAX_BULK_FILES,
    ) -> BulkUploadResult:
        """Validate up to `max_files` resumes, persist valid files, and create parent/child jobs."""
        if not files:
            raise ValueError("At least one file is required.")
        if len(files) > max_files:
            raise ValueError(f"Cannot upload more than {max_files} files at once.")

        if candidate_id is not None:
            await self.candidate_repository.get_by_id_or_raise(db, candidate_id)

        parent_job = await self.async_job_repository.create(
            db,
            {
                "id": str(uuid.uuid4()),
                "job_type": "bulk_upload",
                "entity_type": "resume",
                "status": "PENDING",
                "requested_by": str(requested_by) if requested_by else None,
            },
        )

        skipped: list[dict[str, str]] = []
        resume_ids: list[UUID] = []
        dispatches: list[tuple[str, str]] = []

        for upload_file in files:
            file_name = upload_file.filename or "resume.pdf"
            if upload_file.content_type not in allowed_mime_types:
                skipped.append(
                    {
                        "file_name": file_name,
                        "error": f"Unsupported file type: {upload_file.content_type}",
                    }
                )
                continue

            upload_file.file.seek(0, 2)
            file_size = upload_file.file.tell()
            upload_file.file.seek(0)

            if file_size > max_file_size:
                skipped.append(
                    {
                        "file_name": file_name,
                        "error": f"File size exceeds maximum allowed size of {max_file_size} bytes",
                    }
                )
                continue

            effective_candidate_id = candidate_id
            if effective_candidate_id is None:
                stem = Path(file_name).stem.strip() or "Candidate"
                candidate = await self.candidate_repository.create(
                    db,
                    {
                        "id": uuid.uuid4(),
                        "full_name": stem,
                    },
                )
                effective_candidate_id = candidate.id

            file_url = await storage_service.save_file(file_name, upload_file.file)

            resume = await self.create_resume(
                db,
                {
                    "id": uuid.uuid4(),
                    "candidate_id": effective_candidate_id,
                    "file_name": file_name,
                    "file_url": file_url,
                    "file_type": upload_file.content_type,
                    "file_size": file_size,
                    "parsing_status": "PENDING",
                },
            )

            child_job = await self.async_job_repository.create(
                db,
                {
                    "id": str(uuid.uuid4()),
                    "job_type": "parse_resume",
                    "entity_type": "resume",
                    "entity_id": str(resume.id),
                    "status": "QUEUED",
                    "parent_job_id": parent_job.id,
                    "requested_by": str(requested_by) if requested_by else None,
                },
            )

            resume_ids.append(resume.id)
            dispatches.append((child_job.id, str(resume.id)))

        parent_update: dict[str, Any] = {
            "status": "QUEUED" if dispatches else "FAILED",
            "payload_json": {
                "total_files": len(files),
                "queued_count": len(dispatches),
                "skipped_count": len(skipped),
                "resume_ids": [str(rid) for rid in resume_ids],
            },
        }
        if not dispatches:
            parent_update["error_message"] = "All files were skipped due to validation errors."

        await self.async_job_repository.update(db, parent_job, parent_update)

        return BulkUploadResult(
            parent_job_id=parent_job.id,
            queued_count=len(dispatches),
            skipped=skipped,
            resume_ids=resume_ids,
            dispatches=dispatches,
        )
