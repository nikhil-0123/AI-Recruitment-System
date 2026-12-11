from __future__ import annotations

from datetime import datetime, timezone
from typing import Annotated, Literal
from uuid import UUID

import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, require_roles
from app.core.config import Settings, get_settings
from app.core.enums import UserRole
from app.core.logging import get_logger
from app.db.database import get_db
from app.models.user import User
from app.services.audit_log_service import AuditLogService

logger = get_logger(__name__)
router = APIRouter(prefix="/admin", tags=["Admin"])

SubsystemStatus = Literal["healthy", "degraded", "unavailable", "not_configured"]


class AuditLogItem(BaseModel):
    id: UUID
    user_id: UUID | None = None
    action: str
    entity_type: str
    entity_id: UUID | None = None
    timestamp: datetime

    model_config = ConfigDict(from_attributes=True)


class AuditLogListResponse(BaseModel):
    items: list[AuditLogItem]
    total: int
    page: int
    page_size: int
    pages: int
    has_next: bool
    has_prev: bool


class AdminHealthResponse(BaseModel):
    status: Literal["healthy", "degraded"]
    database: SubsystemStatus
    redis: SubsystemStatus
    version: str
    environment: str
    timestamp: str


async def _check_database(db: AsyncSession) -> SubsystemStatus:
    try:
        await db.execute(text("SELECT 1"))
        return "healthy"
    except Exception as exc:
        logger.warning("admin_health_db_check_failed", error=str(exc))
        return "unavailable"


async def _check_redis(broker_url: str) -> SubsystemStatus:
    if not broker_url or not broker_url.startswith(("redis://", "rediss://")):
        return "not_configured"

    client: aioredis.Redis | None = None
    try:
        client = aioredis.from_url(  # type: ignore[no-untyped-call]
            broker_url,
            socket_connect_timeout=1.0,
            socket_timeout=1.0,
        )
        await client.ping()  # type: ignore[misc]
        return "healthy"
    except Exception as exc:
        logger.warning("admin_health_redis_ping_failed", error=str(exc))
        return "unavailable"
    finally:
        if client is not None:
            try:
                await client.aclose()
            except Exception:
                pass


@router.get(
    "/audit-logs",
    response_model=AuditLogListResponse,
    status_code=status.HTTP_200_OK,
)
async def list_audit_logs(
    _current_user: Annotated[User, Depends(require_roles(UserRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    audit_service: Annotated[AuditLogService, Depends(get_audit_log_service)],
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    user_id: UUID | None = Query(None),
    action: str | None = Query(None),
    entity_type: str | None = Query(None),
) -> AuditLogListResponse:
    """Return a paginated list of PII-free audit log entries (Admin only)."""
    result = await audit_service.list_audit_logs(
        db,
        page=page,
        page_size=page_size,
        user_id=user_id,
        action=action,
        entity_type=entity_type,
    )
    return AuditLogListResponse(
        items=[AuditLogItem.model_validate(item) for item in result.items],
        total=result.total,
        page=result.page,
        page_size=result.page_size,
        pages=result.pages,
        has_next=result.has_next,
        has_prev=result.has_prev,
    )


@router.get(
    "/health",
    response_model=AdminHealthResponse,
    status_code=status.HTTP_200_OK,
)
async def admin_health(
    _current_user: Annotated[User, Depends(require_roles(UserRole.ADMIN))],
    db: Annotated[AsyncSession, Depends(get_db)],
    cfg: Annotated[Settings, Depends(get_settings)],
) -> AdminHealthResponse:
    """Perform DB and fail-open Redis health checks for system administrators."""
    db_status = await _check_database(db)
    redis_status = await _check_redis(cfg.CELERY_BROKER_URL)

    overall: Literal["healthy", "degraded"] = (
        "healthy"
        if db_status == "healthy" and redis_status in ("healthy", "not_configured")
        else "degraded"
    )
    return AdminHealthResponse(
        status=overall,
        database=db_status,
        redis=redis_status,
        version=cfg.APP_VERSION,
        environment=cfg.APP_ENV,
        timestamp=datetime.now(timezone.utc).isoformat(),
    )
