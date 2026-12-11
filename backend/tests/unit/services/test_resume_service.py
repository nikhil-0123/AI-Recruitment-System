from __future__ import annotations

import io
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import UploadFile
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import Headers

from app.core.enums import UserRole
from app.core.security import create_access_token
from app.db.database import get_db
from app.main import app
from app.models.async_job import AsyncJob
from app.models.candidate import Candidate
from app.models.resume import Resume
from app.models.user import User
from app.repositories.exceptions import NotFoundError
from app.repositories.resume_repository import ResumeRepository
from app.services.resume_service import ResumeService


@pytest.mark.asyncio
async def test_create_and_list_resumes(async_session: AsyncSession) -> None:
    service = ResumeService(repository=ResumeRepository())

    candidate = Candidate(full_name="Alice Smith", email="alice@example.com")
    async_session.add(candidate)
    await async_session.flush()

    resume = await service.create_resume(async_session, {
        "candidate_id": candidate.id,
        "file_name": "resume.pdf",
        "file_type": "application/pdf",
    })

    assert resume.id is not None
    assert resume.candidate_id == candidate.id

    items, total = await service.list_resumes(async_session, candidate_id=candidate.id)
    assert total == 1
    assert items[0].id == resume.id


def _make_upload_file(filename: str, content: bytes, content_type: str) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(content),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


@pytest.mark.asyncio
async def test_bulk_upload_auto_creates_candidates_and_jobs_mocked() -> None:
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    mock_storage = AsyncMock()
    mock_storage.save_file.side_effect = lambda name, _f: f"uploads/{name}"

    created_candidates: list[Candidate] = []
    mock_cand_repo = AsyncMock()

    async def _create_cand(_db: AsyncSession, data: dict[str, object]) -> Candidate:
        cand = Candidate(**data)
        created_candidates.append(cand)
        return cand

    mock_cand_repo.create.side_effect = _create_cand

    created_jobs: list[AsyncJob] = []
    mock_job_repo = AsyncMock()

    async def _create_job(_db: AsyncSession, data: dict[str, object]) -> AsyncJob:
        job = AsyncJob(**data)
        created_jobs.append(job)
        return job

    async def _update_job(_db: AsyncSession, job: AsyncJob, data: dict[str, object]) -> AsyncJob:
        for k, v in data.items():
            setattr(job, k, v)
        return job

    mock_job_repo.create.side_effect = _create_job
    mock_job_repo.update.side_effect = _update_job

    service = ResumeService(
        repository=ResumeRepository(),
        candidate_repository=mock_cand_repo,
        async_job_repository=mock_job_repo,
    )

    files = [
        _make_upload_file("alice_smith.pdf", b"%PDF-1.4", "application/pdf"),
        _make_upload_file(
            "bob_jones.docx",
            b"PK\x03\x04docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        ),
        _make_upload_file("notes.txt", b"plain text", "text/plain"),
        _make_upload_file("huge.pdf", b"x" * 100, "application/pdf"),
    ]

    result = await service.bulk_upload(
        mock_db,
        files,
        storage_service=mock_storage,
        candidate_id=None,
        requested_by=uuid4(),
        max_file_size=50,
    )

    assert result.queued_count == 2
    assert len(result.resume_ids) == 2
    assert len(result.dispatches) == 2
    assert len(result.skipped) == 2
    assert result.skipped[0]["file_name"] == "notes.txt"
    assert result.skipped[1]["file_name"] == "huge.pdf"

    assert [c.full_name for c in created_candidates] == ["alice_smith", "bob_jones"]
    parent_job = created_jobs[0]
    assert parent_job.id == result.parent_job_id
    assert parent_job.job_type == "bulk_upload"
    assert parent_job.status == "QUEUED"

    child_jobs = created_jobs[1:]
    assert len(child_jobs) == 2
    for child in child_jobs:
        assert child.job_type == "parse_resume"
        assert child.parent_job_id == parent_job.id
        assert child.status == "QUEUED"


@pytest.mark.asyncio
async def test_bulk_upload_with_candidate_id_and_max_limit_mocked() -> None:
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()
    cand_id = uuid4()

    mock_cand_repo = AsyncMock()
    mock_cand_repo.get_by_id_or_raise.return_value = Candidate(id=cand_id, full_name="Existing")
    mock_storage = AsyncMock()
    mock_storage.save_file.return_value = "uploads/cv.pdf"
    mock_job_repo = AsyncMock()
    mock_job_repo.create.side_effect = lambda _db, data: AsyncJob(**data)
    mock_job_repo.update.side_effect = lambda _db, job, _data: job

    service = ResumeService(
        repository=ResumeRepository(),
        candidate_repository=mock_cand_repo,
        async_job_repository=mock_job_repo,
    )

    result = await service.bulk_upload(
        mock_db,
        [_make_upload_file("cv.pdf", b"%PDF", "application/pdf")],
        storage_service=mock_storage,
        candidate_id=cand_id,
    )
    assert result.queued_count == 1
    mock_cand_repo.get_by_id_or_raise.assert_awaited_once_with(mock_db, cand_id)
    mock_cand_repo.create.assert_not_awaited()

    too_many = [_make_upload_file(f"r{i}.pdf", b"%PDF", "application/pdf") for i in range(101)]
    with pytest.raises(ValueError, match="100"):
        await service.bulk_upload(mock_db, too_many, storage_service=mock_storage)


@pytest.mark.asyncio
async def test_delete_resume_deletes_file_and_ignores_missing_mocked() -> None:
    resume_id = uuid4()
    resume = Resume(
        id=resume_id,
        candidate_id=uuid4(),
        file_name="alice.pdf",
        file_url="uploads/missing_alice.pdf",
        file_type="application/pdf",
        parsing_status="COMPLETED",
    )

    mock_db = AsyncMock(spec=AsyncSession)
    mock_repo = AsyncMock(spec=ResumeRepository)
    mock_repo.get_by_id_or_raise.return_value = resume
    mock_repo.delete.return_value = resume

    mock_storage = AsyncMock()
    mock_storage.delete_file.side_effect = FileNotFoundError("not found")

    service = ResumeService(repository=mock_repo)
    deleted = await service.delete_resume(mock_db, resume_id, storage_service=mock_storage)

    assert deleted.id == resume_id
    mock_storage.delete_file.assert_awaited_once_with("uploads/missing_alice.pdf")
    mock_repo.delete.assert_awaited_once_with(mock_db, resume)


@pytest.mark.asyncio
async def test_resumes_bulk_upload_and_delete_routes_mocked(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.api.deps import get_audit_log_service, get_user_repository
    from app.services.storage_service import get_storage_service

    now = datetime.now(timezone.utc)
    recruiter = User(
        id=uuid4(),
        name="Recruiter",
        email="rec@example.com",
        password_hash="hashed",
        role=UserRole.RECRUITER.value,
        is_active=True,
    )
    hm_user = User(
        id=uuid4(),
        name="HM",
        email="hm@example.com",
        password_hash="hashed",
        role=UserRole.HIRING_MANAGER.value,
        is_active=True,
    )
    users_by_id = {str(recruiter.id): recruiter, str(hm_user.id): hm_user}

    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id_or_raise.side_effect = lambda _db, uid: users_by_id[str(uid)]

    mock_storage = AsyncMock()
    mock_storage.save_file.side_effect = lambda name, _f: f"uploads/{name}"
    mock_storage.delete_file = AsyncMock()

    mock_audit_service = AsyncMock()
    dispatched: list[tuple[tuple[object, ...], dict[str, object]]] = []
    monkeypatch.setattr(
        "app.api.v1.resumes.parse_resume_task.apply_async",
        lambda *args, **kwargs: dispatched.append((args, kwargs)),
    )

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_user_repository] = lambda: mock_user_repo
    app.dependency_overrides[get_storage_service] = lambda: mock_storage
    app.dependency_overrides[get_audit_log_service] = lambda: mock_audit_service

    rec_headers = {"Authorization": f"Bearer {create_access_token(subject=str(recruiter.id))}"}
    hm_headers = {"Authorization": f"Bearer {create_access_token(subject=str(hm_user.id))}"}

    resume_id = uuid4()
    fake_resume = SimpleNamespace(
        id=resume_id,
        candidate_id=uuid4(),
        file_name="r.pdf",
        file_url="uploads/r.pdf",
        file_type="application/pdf",
        file_size=10,
        parsing_status="PENDING",
        uploaded_at=now,
        created_at=now,
        updated_at=now,
    )

    try:
        transport = ASGITransport(app=app)  # type: ignore[arg-type]
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Hiring Manager is forbidden on both new endpoints
            assert (
                await client.post(
                    "/api/v1/resumes/upload-bulk",
                    files=[("files", ("a.pdf", b"%PDF", "application/pdf"))],
                    headers=hm_headers,
                )
            ).status_code == 403
            assert (await client.delete(f"/api/v1/resumes/{resume_id}", headers=hm_headers)).status_code == 403

            # Bulk upload succeeds with 1 valid and 1 skipped
            bulk_res = await client.post(
                "/api/v1/resumes/upload-bulk",
                files=[
                    ("files", ("jane_doe.pdf", b"%PDF-1.4", "application/pdf")),
                    ("files", ("bad.txt", b"text", "text/plain")),
                ],
                headers=rec_headers,
            )
            assert bulk_res.status_code == 202
            body = bulk_res.json()
            assert body["queued_count"] == 1
            assert len(body["resume_ids"]) == 1
            assert len(body["skipped"]) == 1
            assert body["skipped"][0]["file_name"] == "bad.txt"
            assert "parent_job_id" in body
            assert len(dispatched) == 1
            assert dispatched[0][1]["queue"] == "ai"

            # Delete resume succeeds and records DELETE_RESUME audit log
            with patch(
                "app.api.v1.resumes.ResumeService.get_resume",
                new=AsyncMock(return_value=fake_resume),
            ), patch(
                "app.repositories.resume_repository.ResumeRepository.delete",
                new=AsyncMock(return_value=fake_resume),
            ):
                del_res = await client.delete(f"/api/v1/resumes/{resume_id}", headers=rec_headers)
                assert del_res.status_code == 200
                assert del_res.json() == {"resume_id": str(resume_id), "status": "deleted"}
                mock_storage.delete_file.assert_awaited_once_with("uploads/r.pdf")
                mock_audit_service.record_event.assert_any_await(
                    mock_db,
                    action="DELETE_RESUME",
                    entity_type="resume",
                    user_id=recruiter.id,
                    entity_id=resume_id,
                )

            # Delete missing resume returns 404
            with patch(
                "app.api.v1.resumes.ResumeService.get_resume",
                new=AsyncMock(side_effect=NotFoundError("Resume", resume_id)),
            ):
                missing_res = await client.delete(f"/api/v1/resumes/{resume_id}", headers=rec_headers)
                assert missing_res.status_code == 404
    finally:
        app.dependency_overrides = {}
