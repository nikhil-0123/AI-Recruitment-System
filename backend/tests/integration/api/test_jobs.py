from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import create_access_token, get_password_hash
from app.models.audit_log import AuditLog
from app.models.job import Job
from app.models.user import User


@pytest.mark.asyncio
async def test_create_job_defaults_recruiter_id_to_current_user(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    auth_header: dict[str, str],
) -> None:
    response = await client.post(
        "/api/v1/jobs",
        json={
            "title": "Senior Backend Engineer",
            "description": "FastAPI + PostgreSQL",
            "experience_required": 4,
        },
        headers=auth_header,
    )

    assert response.status_code == 201
    job_id = uuid.UUID(response.json()["job_id"])

    job = await async_session.get(Job, job_id)
    assert job is not None
    assert job.recruiter_id == authenticated_test_user.id

    audit_result = await async_session.execute(
        select(AuditLog).where(
            AuditLog.entity_id == job_id,
            AuditLog.action == "CREATE_JOB",
        )
    )
    audit_log = audit_result.scalars().first()
    assert audit_log is not None
    assert audit_log.user_id == authenticated_test_user.id


@pytest.mark.asyncio
async def test_create_job_recruiter_cannot_override_recruiter_id(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    auth_header: dict[str, str],
) -> None:
    other_user = User(
        name="Other Recruiter",
        email="other_recruiter@example.com",
        password_hash=get_password_hash("password123"),
        role=UserRole.RECRUITER.value,
        is_active=True,
    )
    async_session.add(other_user)
    await async_session.flush()

    response = await client.post(
        "/api/v1/jobs",
        json={
            "title": "Unauthorized Override Job",
            "description": "Should fail",
            "recruiter_id": str(other_user.id),
        },
        headers=auth_header,
    )

    assert response.status_code == 403
    assert response.json()["message"] == "Insufficient permissions"


@pytest.mark.asyncio
async def test_create_job_recruiter_can_pass_own_recruiter_id(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    auth_header: dict[str, str],
) -> None:
    response = await client.post(
        "/api/v1/jobs",
        json={
            "title": "Self Owned Job",
            "description": "Allowed",
            "recruiter_id": str(authenticated_test_user.id),
        },
        headers=auth_header,
    )

    assert response.status_code == 201
    job = await async_session.get(Job, uuid.UUID(response.json()["job_id"]))
    assert job is not None
    assert job.recruiter_id == authenticated_test_user.id


@pytest.mark.asyncio
async def test_create_job_admin_can_override_recruiter_id(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    admin_test_user: User,
    admin_auth_header: dict[str, str],
) -> None:
    response = await client.post(
        "/api/v1/jobs",
        json={
            "title": "Admin Assigned Job",
            "description": "Assigned to recruiter",
            "recruiter_id": str(authenticated_test_user.id),
        },
        headers=admin_auth_header,
    )

    assert response.status_code == 201
    job_id = uuid.UUID(response.json()["job_id"])
    job = await async_session.get(Job, job_id)
    assert job is not None
    assert job.recruiter_id == authenticated_test_user.id

    audit_result = await async_session.execute(
        select(AuditLog).where(
            AuditLog.entity_id == job_id,
            AuditLog.action == "CREATE_JOB",
        )
    )
    audit_log = audit_result.scalars().first()
    assert audit_log is not None
    assert audit_log.user_id == admin_test_user.id


@pytest.mark.asyncio
async def test_create_job_unauthenticated_returns_401(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/jobs",
        json={"title": "No Auth", "description": "Should fail"},
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_update_and_delete_job_owner_vs_other_recruiter_vs_admin(
    client: AsyncClient,
    async_session: AsyncSession,
    authenticated_test_user: User,
    auth_header: dict[str, str],
    admin_auth_header: dict[str, str],
) -> None:
    job = Job(
        recruiter_id=authenticated_test_user.id,
        title="Original Title",
        description="Original Desc",
    )
    other_recruiter = User(
        name="Peer Recruiter",
        email="peer_recruiter@example.com",
        password_hash=get_password_hash("password123"),
        role=UserRole.RECRUITER.value,
        is_active=True,
    )
    async_session.add_all([job, other_recruiter])
    await async_session.flush()

    peer_headers = {"Authorization": f"Bearer {create_access_token(subject=str(other_recruiter.id))}"}

    # Peer recruiter cannot update/delete someone else's job
    assert (
        await client.put(
            f"/api/v1/jobs/{job.id}",
            json={"title": "Hijacked"},
            headers=peer_headers,
        )
    ).status_code == 403
    assert (
        await client.delete(f"/api/v1/jobs/{job.id}", headers=peer_headers)
    ).status_code == 403

    # Owner can update
    update_res = await client.put(
        f"/api/v1/jobs/{job.id}",
        json={"title": "Updated Title"},
        headers=auth_header,
    )
    assert update_res.status_code == 200
    assert update_res.json()["title"] == "Updated Title"

    # Admin can delete another recruiter's job
    delete_res = await client.delete(f"/api/v1/jobs/{job.id}", headers=admin_auth_header)
    assert delete_res.status_code == 200
    assert delete_res.json()["status"] == "deleted"
