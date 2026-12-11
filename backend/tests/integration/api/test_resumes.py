import io
import pytest
from httpx import AsyncClient
from typing import Any
import uuid

@pytest.mark.asyncio
async def test_upload_resume_success(
    client: AsyncClient,
    async_session: Any,
    auth_header: dict[str, str],
    monkeypatch,
) -> None:
    candidate_id = uuid.uuid4()
    
    # Create a candidate in the real db session
    from app.models.candidate import Candidate
    candidate = Candidate(id=str(candidate_id), full_name="Test Candidate")
    async_session.add(candidate)
    await async_session.commit()

    monkeypatch.setattr(
        "app.api.v1.resumes.parse_resume_task.apply_async",
        lambda *args, **kwargs: None,
    )
    
    file_content = b"fake pdf content"
    files = {"file": ("test_resume.pdf", io.BytesIO(file_content), "application/pdf")}
    data = {"candidate_id": str(candidate_id)}
    
    response = await client.post("/api/v1/resumes/upload", data=data, files=files, headers=auth_header)
    assert response.status_code == 202
    result = response.json()
    assert result["status"] == "uploaded"
    assert "resume_id" in result

@pytest.mark.asyncio
async def test_upload_resume_invalid_mime_type(
    client: AsyncClient,
    auth_header: dict[str, str],
) -> None:
    candidate_id = uuid.uuid4()
    file_content = b"fake text content"
    files = {"file": ("test.txt", io.BytesIO(file_content), "text/plain")}
    data = {"candidate_id": str(candidate_id)}
    
    response = await client.post("/api/v1/resumes/upload", data=data, files=files, headers=auth_header)
    assert response.status_code == 400
    assert "Unsupported file type" in response.json()["message"]

@pytest.mark.asyncio
async def test_upload_resume_file_too_large(
    client: AsyncClient,
    auth_header: dict[str, str],
    monkeypatch,
) -> None:
    import app.api.v1.resumes as resumes_module
    monkeypatch.setattr(resumes_module, "MAX_FILE_SIZE", 10) # 10 bytes limit
    
    candidate_id = uuid.uuid4()
    file_content = b"this content is way larger than 10 bytes"
    files = {"file": ("test.pdf", io.BytesIO(file_content), "application/pdf")}
    data = {"candidate_id": str(candidate_id)}
    
    response = await client.post("/api/v1/resumes/upload", data=data, files=files, headers=auth_header)
    assert response.status_code == 400
    assert "File size exceeds maximum" in response.json()["message"]


@pytest.mark.asyncio
async def test_upload_resume_unauthenticated(client: AsyncClient) -> None:
    candidate_id = uuid.uuid4()
    files = {"file": ("test.pdf", io.BytesIO(b"fake"), "application/pdf")}
    data = {"candidate_id": str(candidate_id)}
    response = await client.post("/api/v1/resumes/upload", data=data, files=files)
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_upload_bulk_resumes_auto_creates_candidates_and_skips_invalid(
    client: AsyncClient,
    async_session: Any,
    auth_header: dict[str, str],
    monkeypatch,
) -> None:
    from sqlalchemy import select
    from app.models.async_job import AsyncJob
    from app.models.candidate import Candidate

    dispatched: list[tuple[tuple[Any, ...], dict[str, Any]]] = []
    monkeypatch.setattr(
        "app.api.v1.resumes.parse_resume_task.apply_async",
        lambda *args, **kwargs: dispatched.append((args, kwargs)),
    )

    files = [
        ("files", ("alice_applicant.pdf", io.BytesIO(b"%PDF-1.4"), "application/pdf")),
        ("files", ("invalid.txt", io.BytesIO(b"plain text"), "text/plain")),
    ]
    response = await client.post("/api/v1/resumes/upload-bulk", files=files, headers=auth_header)
    assert response.status_code == 202
    body = response.json()
    assert body["queued_count"] == 1
    assert len(body["resume_ids"]) == 1
    assert len(body["skipped"]) == 1
    assert body["skipped"][0]["file_name"] == "invalid.txt"
    assert len(dispatched) == 1
    assert dispatched[0][1]["queue"] == "ai"

    parent_job = await async_session.get(AsyncJob, body["parent_job_id"])
    assert parent_job is not None
    assert parent_job.job_type == "bulk_upload"

    cand_result = await async_session.execute(
        select(Candidate).where(Candidate.full_name == "alice_applicant")
    )
    assert cand_result.scalars().first() is not None


@pytest.mark.asyncio
async def test_upload_bulk_resumes_too_many_files(
    client: AsyncClient,
    auth_header: dict[str, str],
    monkeypatch,
) -> None:
    import app.api.v1.resumes as resumes_module

    monkeypatch.setattr(resumes_module, "MAX_BULK_FILES", 2)
    files = [
        ("files", (f"r{i}.pdf", io.BytesIO(b"%PDF"), "application/pdf"))
        for i in range(3)
    ]
    response = await client.post("/api/v1/resumes/upload-bulk", files=files, headers=auth_header)
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_delete_resume_success_and_audit_log(
    client: AsyncClient,
    async_session: Any,
    auth_header: dict[str, str],
    tmp_path,
) -> None:
    from sqlalchemy import select
    from app.models.audit_log import AuditLog
    from app.models.candidate import Candidate
    from app.models.resume import Resume

    candidate = Candidate(full_name="Delete Target")
    async_session.add(candidate)
    await async_session.flush()

    local_file = tmp_path / "resume_to_delete.pdf"
    local_file.write_bytes(b"%PDF-delete")

    resume = Resume(
        candidate_id=candidate.id,
        file_name="resume_to_delete.pdf",
        file_url=str(local_file),
        file_type="application/pdf",
        parsing_status="COMPLETED",
    )
    async_session.add(resume)
    await async_session.flush()

    response = await client.delete(f"/api/v1/resumes/{resume.id}", headers=auth_header)
    assert response.status_code == 200
    assert response.json()["status"] == "deleted"
    assert not local_file.exists()
    assert await async_session.get(Resume, resume.id) is None

    audit_result = await async_session.execute(
        select(AuditLog).where(
            AuditLog.entity_id == resume.id,
            AuditLog.action == "DELETE_RESUME",
        )
    )
    assert audit_result.scalars().first() is not None
