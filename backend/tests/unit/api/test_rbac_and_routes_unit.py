from __future__ import annotations

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import create_access_token
from app.db.database import get_db
from app.main import app
from app.models.audit_log import AuditLog
from app.models.user import User
from app.repositories.pagination import PaginatedResult


def _make_user(role: UserRole, email: str | None = None) -> User:
    uid = uuid4()
    return User(
        id=uid,
        name=f"{role.value} user",
        email=email or f"{role.value}_{uid}@example.com",
        password_hash="hashed",
        role=role.value,
        is_active=True,
    )


def _auth_headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id))
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def mocked_app_client():
    from app.api.deps import get_audit_log_service, get_user_repository

    users_by_id: dict[str, User] = {}
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()
    mock_db.commit = AsyncMock()
    mock_db.execute = AsyncMock()
    mock_db.get = AsyncMock()

    mock_user_repo = AsyncMock()

    async def _get_by_id_or_raise(_db: AsyncSession, user_id: str) -> User:
        return users_by_id[str(user_id)]

    mock_user_repo.get_by_id_or_raise.side_effect = _get_by_id_or_raise

    mock_audit_service = AsyncMock()

    async def _record_event(
        _db: AsyncSession,
        *,
        action: str,
        entity_type: str,
        user_id=None,
        entity_id=None,
    ) -> AuditLog:
        return AuditLog(
            id=uuid4(),
            user_id=user_id,
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            timestamp=datetime.now(timezone.utc),
        )

    mock_audit_service.record_event.side_effect = _record_event
    mock_audit_service.list_audit_logs.return_value = PaginatedResult.create(
        items=[
            AuditLog(
                id=uuid4(),
                user_id=uuid4(),
                action="LOGIN",
                entity_type="user",
                entity_id=uuid4(),
                timestamp=datetime.now(timezone.utc),
            )
        ],
        total=1,
        page=1,
        page_size=25,
    )

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_user_repository] = lambda: mock_user_repo
    app.dependency_overrides[get_audit_log_service] = lambda: mock_audit_service

    yield SimpleNamespace(
        users_by_id=users_by_id,
        mock_db=mock_db,
        mock_audit_service=mock_audit_service,
    )

    app.dependency_overrides = {}


@pytest.mark.asyncio
async def test_unprefixed_v1_routes_are_not_mounted(mocked_app_client) -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    mocked_app_client.users_by_id[str(recruiter.id)] = recruiter
    headers = _auth_headers(recruiter)

    transport = ASGITransport(app=app)  # type: ignore[arg-type]
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for path in ("/jobs", "/candidates", "/resumes", f"/rankings/{uuid4()}"):
            response = await client.get(path, headers=headers)
            assert response.status_code == 404


@pytest.mark.asyncio
async def test_logout_endpoint_records_audit_event(mocked_app_client) -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    mocked_app_client.users_by_id[str(recruiter.id)] = recruiter

    transport = ASGITransport(app=app)  # type: ignore[arg-type]
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        unauth = await client.post("/api/v1/auth/logout")
        assert unauth.status_code == 401

        response = await client.post("/api/v1/auth/logout", headers=_auth_headers(recruiter))
        assert response.status_code == 200
        assert response.json() == {"success": True, "message": "Logged out"}

    mocked_app_client.mock_audit_service.record_event.assert_awaited_once_with(
        mocked_app_client.mock_db,
        action="LOGOUT",
        entity_type="user",
        user_id=recruiter.id,
        entity_id=recruiter.id,
    )


@pytest.mark.asyncio
async def test_hiring_manager_rbac_unit(mocked_app_client) -> None:
    hm = _make_user(UserRole.HIRING_MANAGER)
    mocked_app_client.users_by_id[str(hm.id)] = hm
    headers = _auth_headers(hm)

    job_id = uuid4()
    cand_id = uuid4()
    now = datetime.now(timezone.utc)
    fake_job = SimpleNamespace(
        id=job_id,
        recruiter_id=uuid4(),
        title="SWE",
        description="Desc",
        experience_required=2,
        education_required="BS",
        status="draft",
        created_at=now,
        updated_at=now,
    )
    fake_candidate = SimpleNamespace(
        id=cand_id,
        full_name="Alice",
        email="alice@example.com",
        phone=None,
        linkedin_url=None,
        experience_years=3.0,
        education="BS",
        created_at=now,
        updated_at=now,
    )
    fake_async_job = MagicMock()
    fake_async_job.to_dict.return_value = {
        "job_id": str(job_id),
        "job_type": "parse_resume",
        "status": "COMPLETED",
        "entity_type": "resume",
        "entity_id": str(cand_id),
        "attempts": 1,
        "max_attempts": 3,
        "payload": None,
        "result": None,
        "error_message": None,
        "created_at": now,
        "started_at": now,
        "completed_at": now,
    }
    rankings_result = MagicMock()
    rankings_result.mappings.return_value.fetchall.return_value = []
    mocked_app_client.mock_db.execute.return_value = rankings_result

    transport = ASGITransport(app=app)  # type: ignore[arg-type]
    with (
        patch("app.api.v1.jobs.JobService.list_jobs", new=AsyncMock(return_value=([fake_job], 1))),
        patch("app.api.v1.jobs.JobService.get_job", new=AsyncMock(return_value=fake_job)),
        patch("app.api.v1.jobs_status.AsyncJobService.get_job", new=AsyncMock(return_value=fake_async_job)),
        patch("app.api.v1.candidates.CandidateService.list_candidates", new=AsyncMock(return_value=([fake_candidate], 1))),
        patch("app.api.v1.candidates.CandidateService.get_candidate", new=AsyncMock(return_value=fake_candidate)),
        patch("app.api.v1.ai.AsyncJobService.get_job", new=AsyncMock(return_value=fake_async_job)),
        patch("app.api.v1.ai.AIPipelineService.get_skill_gap", new=AsyncMock(return_value={"matching_skills": ["Python"], "missing_skills": [], "match_percentage": 100.0})),
    ):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Allowed reads
            assert (await client.get("/api/v1/jobs", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/jobs/{job_id}", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/jobs/status/{job_id}", headers=headers)).status_code == 200
            assert (await client.get("/api/v1/candidates", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/candidates/{cand_id}", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/rankings/{job_id}", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/ai/jobs/{job_id}", headers=headers)).status_code == 200
            assert (await client.get(f"/api/v1/ai/skill-gap/{cand_id}/{job_id}", headers=headers)).status_code == 200

            # Forbidden: all /resumes routes
            assert (await client.get("/api/v1/resumes", headers=headers)).status_code == 403
            assert (await client.get(f"/api/v1/resumes/{uuid4()}", headers=headers)).status_code == 403
            assert (
                await client.post(
                    "/api/v1/resumes/upload",
                    data={"candidate_id": str(cand_id)},
                    files={"file": ("r.pdf", b"%PDF", "application/pdf")},
                    headers=headers,
                )
            ).status_code == 403

            # Forbidden: mutations
            assert (await client.post("/api/v1/jobs", json={"title": "X", "description": "Y"}, headers=headers)).status_code == 403
            assert (await client.put(f"/api/v1/jobs/{job_id}", json={"title": "Y"}, headers=headers)).status_code == 403
            assert (await client.delete(f"/api/v1/jobs/{job_id}", headers=headers)).status_code == 403
            assert (await client.post(f"/api/v1/jobs/{job_id}/analyze", headers=headers)).status_code == 403
            assert (await client.post("/api/v1/candidates", json={"full_name": "Bob"}, headers=headers)).status_code == 403
            assert (await client.post(f"/api/v1/rankings/generate/{job_id}", headers=headers)).status_code == 403
            assert (await client.post("/api/v1/ai/generate", json={"candidate_id": str(cand_id), "job_id": str(job_id)}, headers=headers)).status_code == 403

            # Forbidden: admin routes
            assert (await client.get("/api/v1/admin/audit-logs", headers=headers)).status_code == 403
            assert (await client.get("/api/v1/admin/health", headers=headers)).status_code == 403


@pytest.mark.asyncio
async def test_recruiter_and_admin_rbac_and_job_recruiter_override_unit(mocked_app_client) -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    other_recruiter = _make_user(UserRole.RECRUITER)
    admin = _make_user(UserRole.ADMIN)
    mocked_app_client.users_by_id[str(recruiter.id)] = recruiter
    mocked_app_client.users_by_id[str(other_recruiter.id)] = other_recruiter
    mocked_app_client.users_by_id[str(admin.id)] = admin

    rec_headers = _auth_headers(recruiter)
    admin_headers = _auth_headers(admin)

    captured_payloads: list[dict] = []

    async def _fake_create_job(_db: AsyncSession, job_data: dict):
        captured_payloads.append(job_data)
        return SimpleNamespace(id=uuid4(), recruiter_id=job_data["recruiter_id"])

    transport = ASGITransport(app=app)  # type: ignore[arg-type]
    with (
        patch("app.api.v1.jobs.JobService.create_job", new=AsyncMock(side_effect=_fake_create_job)),
        patch("app.api.v1.admin._check_redis", new=AsyncMock(return_value="healthy")),
    ):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            # Recruiter: POST /api/v1/jobs without recruiter_id defaults to current_user.id
            r1 = await client.post(
                "/api/v1/jobs",
                json={"title": "Backend Eng", "description": "Python"},
                headers=rec_headers,
            )
            assert r1.status_code == 201
            assert captured_payloads[-1]["recruiter_id"] == recruiter.id

            # Recruiter: POST /api/v1/jobs with another user's recruiter_id -> 403
            r2 = await client.post(
                "/api/v1/jobs",
                json={"title": "Backend Eng", "description": "Python", "recruiter_id": str(other_recruiter.id)},
                headers=rec_headers,
            )
            assert r2.status_code == 403

            # Admin: POST /api/v1/jobs overriding recruiter_id -> 201
            r3 = await client.post(
                "/api/v1/jobs",
                json={"title": "Backend Eng", "description": "Python", "recruiter_id": str(other_recruiter.id)},
                headers=admin_headers,
            )
            assert r3.status_code == 201
            assert captured_payloads[-1]["recruiter_id"] == other_recruiter.id

            # Recruiter: /admin/* -> 403
            assert (await client.get("/api/v1/admin/audit-logs", headers=rec_headers)).status_code == 403
            assert (await client.get("/api/v1/admin/health", headers=rec_headers)).status_code == 403

            # Admin: /admin/* -> 200
            audit_res = await client.get("/api/v1/admin/audit-logs", headers=admin_headers)
            assert audit_res.status_code == 200
            audit_body = audit_res.json()
            assert audit_body["total"] == 1
            assert len(audit_body["items"]) == 1
            assert set(audit_body["items"][0].keys()) == {
                "id",
                "user_id",
                "action",
                "entity_type",
                "entity_id",
                "timestamp",
            }

            health_res = await client.get("/api/v1/admin/health", headers=admin_headers)
            assert health_res.status_code == 200
            assert health_res.json()["database"] == "healthy"
            assert health_res.json()["redis"] == "healthy"
