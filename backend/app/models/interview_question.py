from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.candidate import Candidate
    from app.models.job import Job


class InterviewQuestion(Base):
    """ORM model for generated or fallback interview questions per candidate and job."""

    __tablename__ = "interview_questions"

    candidate_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey(
            "candidates.id",
            ondelete="CASCADE",
            name="fk_interview_questions_candidate_id_candidates",
        ),
        nullable=False,
    )

    job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        sa.ForeignKey(
            "jobs.id",
            ondelete="CASCADE",
            name="fk_interview_questions_job_id_jobs",
        ),
        nullable=False,
    )

    question_type: Mapped[str] = mapped_column(
        sa.String(50),
        nullable=False,
    )

    difficulty: Mapped[str] = mapped_column(
        sa.String(20),
        nullable=False,
        default="Medium",
        server_default="Medium",
    )

    expected_skill: Mapped[str] = mapped_column(
        sa.String(100),
        nullable=False,
        default="General",
        server_default="General",
    )

    question_text: Mapped[str] = mapped_column(
        sa.Text,
        nullable=False,
    )

    is_fallback: Mapped[bool] = mapped_column(
        sa.Boolean,
        nullable=False,
        default=False,
        server_default=sa.text("false"),
    )

    # Relationships
    candidate: Mapped["Candidate"] = relationship("Candidate", lazy="raise")
    job: Mapped["Job"] = relationship("Job", lazy="raise")

    __table_args__ = (
        sa.Index("idx_interview_questions_candidate_job", "candidate_id", "job_id"),
        sa.Index("idx_interview_questions_candidate_id", "candidate_id"),
        sa.Index("idx_interview_questions_job_id", "job_id"),
    )

    def __repr__(self) -> str:
        return (
            f"<InterviewQuestion(id={self.id}, candidate_id={self.candidate_id}, "
            f"job_id={self.job_id}, question_type={self.question_type!r})>"
        )
