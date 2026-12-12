from __future__ import annotations

import io
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.async_job import AsyncJob, AsyncJobStatus
from app.models.candidate import Candidate
from app.models.job import Job
from app.models.resume import Resume
from app.models.user import User


@pytest.mark.asyncio
async def test_hiring_manager_read_allowed_and_mutations_and_resumes_forbidden(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    hiring_manager_auth_header: dict[str, str],
) -> None:
    job = Job(
        recruiter_id=authenticated_test_user.id,
        title="Platform Engineer",
        description="Build reliable services",
    )
    candidate = Candidate(full_name="Jane Candidate", email="jane.cand@example.com")
    async_job = AsyncJob(
        id=str(uuid.uuid4()),
        job_type="parse_resume",
        status=AsyncJobStatus.COMPLETED.value,
        priority=1,
        attempts=1,
        max_attempts=3,
    )
    async_session.add_all([job, candidate, async_job])
    await async_session.flush()

    resume = Resume(
        candidate_id=candidate.id,
        file_name="resume.pdf",
        file_url="uploads/resume.pdf",
        file_type="application/pdf",
        parsing_status="COMPLETED",
    )
    async_session.add(resume)
    await async_session.flush()

    # Allowed read endpoints
    assert (await client.get("/api/v1/jobs", headers=hiring_manager_auth_header)).status_code == 200
    assert (
        await client.get(f"/api/v1/jobs/{job.id}", headers=hiring_manager_auth_header)
    ).status_code == 200
    assert (
        await client.get(
            f"/api/v1/jobs/status/{async_job.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 200
    assert (
        await client.get("/api/v1/candidates", headers=hiring_manager_auth_header)
    ).status_code == 200
    assert (
        await client.get(
            f"/api/v1/candidates/{candidate.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 200
    assert (
        await client.get(
            f"/api/v1/rankings/{job.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 200
    assert (
        await client.get(
            f"/api/v1/ai/jobs/{async_job.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 200

    # Forbidden: /resumes endpoints (including read)
    assert (
        await client.get("/api/v1/resumes", headers=hiring_manager_auth_header)
    ).status_code == 403
    assert (
        await client.get(
            f"/api/v1/resumes/{resume.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/resumes/upload",
            data={"candidate_id": str(candidate.id)},
            files={"file": ("r.pdf", io.BytesIO(b"pdf"), "application/pdf")},
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403

    # Forbidden: mutations
    assert (
        await client.post(
            "/api/v1/jobs",
            json={"title": "HM Job", "description": "Forbidden"},
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.put(
            f"/api/v1/jobs/{job.id}",
            json={"title": "Edited"},
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.delete(
            f"/api/v1/jobs/{job.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/candidates",
            json={"full_name": "Blocked Candidate"},
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.post(
            f"/api/v1/rankings/generate/{job.id}",
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/ai/generate",
            json={"candidate_id": str(candidate.id), "job_id": str(job.id)},
            headers=hiring_manager_auth_header,
        )
    ).status_code == 403

    # Forbidden: /admin/*
    assert (
        await client.get("/api/v1/admin/audit-logs", headers=hiring_manager_auth_header)
    ).status_code == 403
    assert (
        await client.get("/api/v1/admin/health", headers=hiring_manager_auth_header)
    ).status_code == 403


@pytest.mark.asyncio
async def test_recruiter_mutations_allowed_and_admin_endpoints_forbidden(
    client: AsyncClient,
    auth_header: dict[str, str],
) -> None:
    job_res = await client.post(
        "/api/v1/jobs",
        json={"title": "Recruiter Job", "description": "Allowed"},
        headers=auth_header,
    )
    assert job_res.status_code == 201
    job_id = job_res.json()["job_id"]

    cand_res = await client.post(
        "/api/v1/candidates",
        json={"full_name": "Allowed Candidate", "email": "allowed@example.com"},
        headers=auth_header,
    )
    assert cand_res.status_code == 201

    update_res = await client.put(
        f"/api/v1/jobs/{job_id}",
        json={"title": "Recruiter Job Updated"},
        headers=auth_header,
    )
    assert update_res.status_code == 200

    delete_res = await client.delete(
        f"/api/v1/jobs/{job_id}",
        headers=auth_header,
    )
    assert delete_res.status_code == 200

    # Admin endpoints forbidden for recruiter
    assert (await client.get("/api/v1/admin/audit-logs", headers=auth_header)).status_code == 403
    assert (await client.get("/api/v1/admin/health", headers=auth_header)).status_code == 403


@pytest.mark.asyncio
async def test_admin_endpoints_return_200_for_admin(
    client: AsyncClient,
    admin_auth_header: dict[str, str],
) -> None:
    # Trigger an audited action first
    await client.post("/api/v1/auth/logout", headers=admin_auth_header)

    audit_res = await client.get("/api/v1/admin/audit-logs", headers=admin_auth_header)
    assert audit_res.status_code == 200
    audit_data = audit_res.json()
    assert audit_data["total"] >= 1
    assert any(item["action"] == "LOGOUT" for item in audit_data["items"])
    for item in audit_data["items"]:
        assert set(item.keys()) == {
            "id",
            "user_id",
            "action",
            "entity_type",
            "entity_id",
            "timestamp",
        }

    health_res = await client.get("/api/v1/admin/health", headers=admin_auth_header)
    assert health_res.status_code == 200
    health_data = health_res.json()
    assert health_data["database"] == "healthy"
    assert health_data["redis"] in ("healthy", "unavailable", "not_configured")
    assert health_data["status"] in ("healthy", "degraded")
