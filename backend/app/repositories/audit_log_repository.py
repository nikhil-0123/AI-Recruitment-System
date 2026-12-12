from __future__ import annotations

from typing import Any
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.repositories.base import BaseRepository
from app.repositories.pagination import PageParams, PaginatedResult
from app.repositories.sort import SortOrder, SortParams


class AuditLogRepository(BaseRepository[AuditLog]):
    """Repository for immutable audit log records."""

    def __init__(self) -> None:
        super().__init__(AuditLog)

    async def list_logs(
        self,
        db: AsyncSession,
        *,
        page: int = 1,
        page_size: int = 25,
        user_id: UUID | None = None,
        action: str | None = None,
        entity_type: str | None = None,
    ) -> PaginatedResult[AuditLog]:
        filters: dict[str, Any] = {}
        if user_id is not None:
            filters["user_id"] = user_id
        if action is not None:
            filters["action"] = action
        if entity_type is not None:
            filters["entity_type"] = entity_type

        return await self.list(
            db,
            filters=filters or None,
            sort_params=SortParams(sort_by="timestamp", sort_order=SortOrder.DESC),
            page_params=PageParams(page=page, page_size=page_size),
        )
