from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.repositories.audit_log_repository import AuditLogRepository
from app.services.audit_log_service import AuditLogService


def test_audit_log_model_contains_no_pii_columns() -> None:
    """Governance check: audit_logs table stores only IDs, action, entity_type, and timestamps."""
    columns = set(AuditLog.__table__.columns.keys())
    expected = {
        "id",
        "user_id",
        "action",
        "entity_type",
        "entity_id",
        "timestamp",
        "created_at",
        "updated_at",
    }
    assert columns == expected
    forbidden_pii_columns = {
        "email",
        "name",
        "full_name",
        "phone",
        "password",
        "password_hash",
        "resume_text",
        "raw_text",
        "file_url",
        "payload",
        "details",
    }
    assert columns.isdisjoint(forbidden_pii_columns)


@pytest.mark.asyncio
async def test_audit_log_service_record_event_with_mocked_session() -> None:
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    repo = AuditLogRepository()
    service = AuditLogService(repository=repo)

    user_id = uuid4()
    entity_id = uuid4()

    audit_log = await service.record_event(
        mock_db,
        action="CREATE_JOB",
        entity_type="job",
        user_id=str(user_id),
        entity_id=str(entity_id),
    )

    mock_db.add.assert_called_once()
    added_obj = mock_db.add.call_args.args[0]
    assert isinstance(added_obj, AuditLog)
    assert added_obj is audit_log
    assert isinstance(added_obj.user_id, UUID)
    assert isinstance(added_obj.entity_id, UUID)
    assert added_obj.user_id == user_id
    assert added_obj.entity_id == entity_id
    assert added_obj.action == "CREATE_JOB"
    assert added_obj.entity_type == "job"
    mock_db.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_audit_log_service_record_event_allows_null_ids() -> None:
    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.add = MagicMock()
    mock_db.flush = AsyncMock()

    service = AuditLogService(repository=AuditLogRepository())
    audit_log = await service.record_event(
        mock_db,
        action="LOGOUT",
        entity_type="user",
        user_id=None,
        entity_id=None,
    )

    assert audit_log.user_id is None
    assert audit_log.entity_id is None
    assert audit_log.action == "LOGOUT"
    assert audit_log.entity_type == "user"
    mock_db.add.assert_called_once_with(audit_log)
    mock_db.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_audit_log_repository_list_logs_with_mocked_session() -> None:
    user_id = uuid4()
    entity_id = uuid4()
    entry = AuditLog(
        id=uuid4(),
        user_id=user_id,
        action="LOGIN",
        entity_type="user",
        entity_id=entity_id,
        timestamp=datetime.now(timezone.utc),
    )

    list_result = MagicMock()
    list_result.scalars.return_value.all.return_value = [entry]

    count_result = MagicMock()
    count_result.scalar_one.return_value = 1

    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.execute = AsyncMock(side_effect=[list_result, count_result])

    repo = AuditLogRepository()
    service = AuditLogService(repository=repo)

    paginated = await service.list_audit_logs(
        mock_db,
        page=1,
        page_size=10,
        user_id=user_id,
        action="LOGIN",
        entity_type="user",
    )

    assert paginated.total == 1
    assert paginated.page == 1
    assert paginated.page_size == 10
    assert len(paginated.items) == 1
    assert paginated.items[0].action == "LOGIN"
    assert paginated.items[0].user_id == user_id
    assert paginated.items[0].entity_id == entity_id
    assert mock_db.execute.await_count == 2
