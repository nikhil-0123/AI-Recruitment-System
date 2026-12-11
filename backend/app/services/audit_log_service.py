from __future__ import annotations

from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.models.audit_log import AuditLog
from app.repositories.audit_log_repository import AuditLogRepository
from app.repositories.pagination import PaginatedResult

logger = get_logger(__name__)


def _coerce_uuid(value: UUID | str | None) -> UUID | None:
    if value is None or isinstance(value, UUID):
        return value
    return UUID(str(value))


class AuditLogService:
    """Service for recording and querying PII-free audit log events."""

    def __init__(self, repository: AuditLogRepository | None = None) -> None:
        self.repository = repository or AuditLogRepository()

    async def record_event(
        self,
        db: AsyncSession,
        *,
        action: str,
        entity_type: str,
        user_id: UUID | str | None = None,
        entity_id: UUID | str | None = None,
    ) -> AuditLog:
        """Persist a PII-free audit event containing only IDs, action, and entity type."""
        parsed_user_id = _coerce_uuid(user_id)
        parsed_entity_id = _coerce_uuid(entity_id)

        audit_log = await self.repository.create(
            db,
            {
                "user_id": parsed_user_id,
                "action": action,
                "entity_type": entity_type,
                "entity_id": parsed_entity_id,
            },
        )
        logger.info(
            "audit_event_recorded",
            action=action,
            entity_type=entity_type,
            entity_id=str(parsed_entity_id) if parsed_entity_id else None,
            user_id=str(parsed_user_id) if parsed_user_id else None,
        )
        return audit_log

    async def list_audit_logs(
        self,
        db: AsyncSession,
        *,
        page: int = 1,
        page_size: int = 25,
        user_id: UUID | None = None,
        action: str | None = None,
        entity_type: str | None = None,
    ) -> PaginatedResult[AuditLog]:
        """Return paginated audit log entries ordered newest-first."""
        return await self.repository.list_logs(
            db,
            page=page,
            page_size=page_size,
            user_id=user_id,
            action=action,
            entity_type=entity_type,
        )
