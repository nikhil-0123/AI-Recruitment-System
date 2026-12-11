from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Optional

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.job import Job
    from app.models.user import User


class Report(Base):
    """ORM model for exported candidate ranking and analytics reports."""

    __tablename__ = "reports"

    recruiter_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey(
            "users.id",
            ondelete="CASCADE",
            name="fk_reports_recruiter_id_users",
        ),
        nullable=False,
    )

    job_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey(
            "jobs.id",
            ondelete="SET NULL",
            name="fk_reports_job_id_jobs",
        ),
        nullable=True,
    )

    report_type: Mapped[str] = mapped_column(
        sa.String(20),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        sa.String(30),
        nullable=False,
        default="PENDING",
        server_default="PENDING",
    )

    file_url: Mapped[Optional[str]] = mapped_column(
        sa.Text,
        nullable=True,
    )

    generated_at: Mapped[Optional[datetime]] = mapped_column(
        sa.DateTime(timezone=True),
        nullable=True,
    )

    # Relationships
    recruiter: Mapped["User"] = relationship("User", lazy="raise")
    job: Mapped[Optional["Job"]] = relationship("Job", lazy="raise")

    __table_args__ = (
        sa.Index("idx_reports_recruiter_id", "recruiter_id"),
        sa.Index("idx_reports_job_id", "job_id"),
        sa.Index("idx_reports_status", "status"),
    )

    def __repr__(self) -> str:
        return (
            f"<Report(id={self.id}, recruiter_id={self.recruiter_id}, "
            f"report_type={self.report_type!r}, status={self.status!r})>"
        )
