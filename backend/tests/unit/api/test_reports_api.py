from __future__ import annotations

import io
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, get_user_repository
from app.api.v1.reports import (
    get_async_job_service,
    get_report_service,
    router as reports_router,
)
from app.core.enums import UserRole
from app.core.exceptions import ConflictError, register_exception_handlers
from app.core.security import create_access_token
from app.db.database import get_db
from app.models.audit_log import AuditLog
from app.models.report import Report
from app.models.user import User
from app.repositories.exceptions import NotFoundError
from app.services.report_service import ReportPermissionError


def _make_user(role: UserRole) -> User:
    uid = uuid4()
    return User(
        id=uid,
        name=f"{role.value} user",
        email=f"{role.value}_{uid}@example.com",
        password_hash="hashed",
        role=role.value,
        is_active=True,
    )


def _auth_headers(user: User) -> dict[str, str]:
    token = create_access_token(subject=str(user.id))
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def reports_test_ctx():
    test_app = FastAPI()
    register_exception_handlers(test_app)
    test_app.include_router(reports_router, prefix="/api/v1")

    users_by_id: dict[str, User] = {}
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.commit = AsyncMock()
    mock_db.flush = AsyncMock()

    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id_or_raise.side_effect = (
        lambda _db, user_id: users_by_id[str(user_id)]
    )

    mock_audit_service = AsyncMock()
    mock_audit_service.record_event.return_value = AuditLog(
        id=uuid4(),
        user_id=uuid4(),
        action="GENERATE_REPORT",
        entity_type="report",
        entity_id=uuid4(),
        timestamp=datetime.now(timezone.utc),
    )

    mock_report_service = MagicMock()
    mock_report_service.create_report_record = AsyncMock()
    mock_report_service.generate_report = AsyncMock()
    mock_report_service.get_report_for_download = AsyncMock()
    mock_report_service.list_reports = AsyncMock(return_value=[])

    mock_async_job_service = MagicMock()
    mock_async_job_service.create_job = AsyncMock()
    mock_async_job_service.update_job = AsyncMock()

    test_app.dependency_overrides[get_db] = lambda: mock_db
    test_app.dependency_overrides[get_user_repository] = lambda: mock_user_repo
    test_app.dependency_overrides[get_audit_log_service] = lambda: mock_audit_service
    test_app.dependency_overrides[get_report_service] = lambda: mock_report_service
    test_app.dependency_overrides[get_async_job_service] = lambda: mock_async_job_service

    yield SimpleNamespace(
        app=test_app,
        users_by_id=users_by_id,
        mock_db=mock_db,
        mock_audit_service=mock_audit_service,
        mock_report_service=mock_report_service,
        mock_async_job_service=mock_async_job_service,
    )

    test_app.dependency_overrides = {}


@pytest.mark.asyncio
@pytest.mark.parametrize("report_type", ["pdf", "csv", "xlsx"])
async def test_create_report_endpoints_dispatch_and_audit(
    reports_test_ctx,
    report_type: str,
) -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    reports_test_ctx.users_by_id[str(recruiter.id)] = recruiter

    job_id = uuid4()
    report_id = uuid4()
    async_job_id = str(uuid4())
    now = datetime.now(timezone.utc)

    reports_test_ctx.mock_report_service.create_report_record.return_value = Report(
        id=report_id,
        recruiter_id=recruiter.id,
        job_id=job_id,
        report_type=report_type,
        status="PENDING",
        created_at=now,
        updated_at=now,
    )
    reports_test_ctx.mock_async_job_service.create_job.return_value = SimpleNamespace(
        id=async_job_id,
        status="PENDING",
    )

    fake_apply_async = MagicMock(return_value=SimpleNamespace(id="celery-task-123"))
    fake_task = MagicMock(apply_async=fake_apply_async)

    transport = ASGITransport(app=reports_test_ctx.app)  # type: ignore[arg-type]
    with (
        patch("app.api.v1.reports.celery_app", new=MagicMock()),
        patch("app.api.v1.reports.generate_report_task", new=fake_task),
    ):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                f"/api/v1/reports/{report_type}/{job_id}",
                headers=_auth_headers(recruiter),
            )

    assert resp.status_code == 202
    assert resp.json() == {
        "report_id": str(report_id),
        "job_id": str(job_id),
        "async_job_id": async_job_id,
        "report_type": report_type,
        "status": "QUEUED",
    }
    fake_apply_async.assert_called_once_with(
        args=[async_job_id, str(report_id)],
        queue="exports",
    )
    reports_test_ctx.mock_audit_service.record_event.assert_awaited_once_with(
        reports_test_ctx.mock_db,
        action="GENERATE_REPORT",
        entity_type="report",
        user_id=recruiter.id,
        entity_id=report_id,
    )


@pytest.mark.asyncio
async def test_create_report_inline_fallback_when_celery_none_and_missing_job(
    reports_test_ctx,
) -> None:
    admin = _make_user(UserRole.ADMIN)
    reports_test_ctx.users_by_id[str(admin.id)] = admin

    job_id = uuid4()
    report_id = uuid4()
    async_job_id = str(uuid4())
    now = datetime.now(timezone.utc)

    pending_report = Report(
        id=report_id,
        recruiter_id=admin.id,
        job_id=job_id,
        report_type="csv",
        status="PENDING",
        created_at=now,
        updated_at=now,
    )
    completed_report = Report(
        id=report_id,
        recruiter_id=admin.id,
        job_id=job_id,
        report_type="csv",
        status="COMPLETED",
        file_url="uploads/report.csv",
        generated_at=now,
        created_at=now,
        updated_at=now,
    )
    reports_test_ctx.mock_report_service.create_report_record.return_value = pending_report
    reports_test_ctx.mock_report_service.generate_report.return_value = completed_report
    reports_test_ctx.mock_async_job_service.create_job.return_value = SimpleNamespace(
        id=async_job_id,
        status="PENDING",
    )

    transport = ASGITransport(app=reports_test_ctx.app)  # type: ignore[arg-type]
    with patch("app.api.v1.reports.celery_app", new=None):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(
                f"/api/v1/reports/csv/{job_id}",
                headers=_auth_headers(admin),
            )
            assert resp.status_code == 202
            assert resp.json()["status"] == "COMPLETED"

            reports_test_ctx.mock_report_service.create_report_record.side_effect = NotFoundError(
                "Job", job_id
            )
            missing_resp = await client.post(
                f"/api/v1/reports/pdf/{job_id}",
                headers=_auth_headers(admin),
            )
            assert missing_resp.status_code == 404


@pytest.mark.asyncio
async def test_reports_rbac_and_list_endpoint(reports_test_ctx) -> None:
    hm = _make_user(UserRole.HIRING_MANAGER)
    recruiter = _make_user(UserRole.RECRUITER)
    reports_test_ctx.users_by_id[str(hm.id)] = hm
    reports_test_ctx.users_by_id[str(recruiter.id)] = recruiter

    now = datetime.now(timezone.utc)
    job_id = uuid4()
    sample_report = Report(
        id=uuid4(),
        recruiter_id=recruiter.id,
        job_id=job_id,
        report_type="pdf",
        status="COMPLETED",
        file_url="uploads/r.pdf",
        generated_at=now,
        created_at=now,
        updated_at=now,
    )
    reports_test_ctx.mock_report_service.list_reports.return_value = [sample_report]

    transport = ASGITransport(app=reports_test_ctx.app)  # type: ignore[arg-type]
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        # Unauthenticated rejected
        assert (await client.get("/api/v1/reports")).status_code == 401
        assert (await client.post(f"/api/v1/reports/pdf/{job_id}")).status_code == 401

        # Hiring manager cannot trigger generation
        assert (
            await client.post(f"/api/v1/reports/pdf/{job_id}", headers=_auth_headers(hm))
        ).status_code == 403
        assert (
            await client.post(f"/api/v1/reports/csv/{job_id}", headers=_auth_headers(hm))
        ).status_code == 403
        assert (
            await client.post(f"/api/v1/reports/xlsx/{job_id}", headers=_auth_headers(hm))
        ).status_code == 403

        # Hiring manager and recruiter can list reports
        hm_list = await client.get(
            f"/api/v1/reports?job_id={job_id}",
            headers=_auth_headers(hm),
        )
        assert hm_list.status_code == 200
        body = hm_list.json()
        assert len(body) == 1
        assert body[0]["id"] == str(sample_report.id)
        assert body[0]["report_type"] == "pdf"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("report_type", "expected_content_type", "payload"),
    [
        ("pdf", "application/pdf", b"%PDF-1.4\n"),
        ("csv", "text/csv", b"rank,full_name\n1,Alice\n"),
        (
            "xlsx",
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            b"PK\x03\x04xlsx",
        ),
    ],
)
async def test_download_report_content_types_and_errors(
    reports_test_ctx,
    report_type: str,
    expected_content_type: str,
    payload: bytes,
) -> None:
    recruiter = _make_user(UserRole.RECRUITER)
    reports_test_ctx.users_by_id[str(recruiter.id)] = recruiter

    report_id = uuid4()
    report = Report(
        id=report_id,
        recruiter_id=recruiter.id,
        job_id=uuid4(),
        report_type=report_type,
        status="COMPLETED",
        file_url=f"uploads/report_{report_id}.{report_type}",
    )
    reports_test_ctx.mock_report_service.get_report_for_download.return_value = (
        report,
        io.BytesIO(payload),
    )

    transport = ASGITransport(app=reports_test_ctx.app)  # type: ignore[arg-type]
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get(
            f"/api/v1/reports/download/{report_id}",
            headers=_auth_headers(recruiter),
        )
        assert resp.status_code == 200
        assert resp.headers["content-type"].startswith(expected_content_type)
        assert (
            resp.headers["content-disposition"]
            == f'attachment; filename="report_{report_id}.{report_type}"'
        )
        assert resp.content == payload

        # 403 when non-owner
        reports_test_ctx.mock_report_service.get_report_for_download.side_effect = (
            ReportPermissionError()
        )
        assert (
            await client.get(
                f"/api/v1/reports/download/{report_id}",
                headers=_auth_headers(recruiter),
            )
        ).status_code == 403

        # 409 when not completed
        reports_test_ctx.mock_report_service.get_report_for_download.side_effect = ConflictError(
            "Not ready"
        )
        assert (
            await client.get(
                f"/api/v1/reports/download/{report_id}",
                headers=_auth_headers(recruiter),
            )
        ).status_code == 409

        # 404 when missing
        reports_test_ctx.mock_report_service.get_report_for_download.side_effect = NotFoundError(
            "Report", report_id
        )
        assert (
            await client.get(
                f"/api/v1/reports/download/{report_id}",
                headers=_auth_headers(recruiter),
            )
        ).status_code == 404
