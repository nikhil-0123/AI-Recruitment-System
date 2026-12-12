from __future__ import annotations

import uuid

import sqlalchemy as sa
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.report import Report
from app.repositories.base import BaseRepository
from app.repositories.exceptions import DatabaseError, NotFoundError


class ReportRepository(BaseRepository[Report]):
    """Repository for managing recruiter report generation records."""

    def __init__(self) -> None:
        super().__init__(Report)

    async def get_by_id_or_raise(
        self,
        db: AsyncSession,
        report_id: uuid.UUID,
    ) -> Report:
        report = await self.get_by_id(db, report_id)
        if report is None:
            raise NotFoundError("Report", report_id)
        return report

    async def list_by_recruiter(
        self,
        db: AsyncSession,
        recruiter_id: uuid.UUID,
        job_id: uuid.UUID | None = None,
        status: str | None = None,
        report_type: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> list[Report]:
        try:
            query = select(Report).where(Report.recruiter_id == recruiter_id)
            if job_id is not None:
                query = query.where(Report.job_id == job_id)
            if status is not None:
                query = query.where(Report.status == status)
            if report_type is not None:
                query = query.where(Report.report_type == report_type)
            query = query.order_by(Report.created_at.desc()).limit(limit).offset(offset)
            result = await db.execute(query)
            return list(result.scalars().all())
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc
