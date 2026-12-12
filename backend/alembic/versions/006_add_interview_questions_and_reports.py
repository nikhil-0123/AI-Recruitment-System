"""Add interview_questions and reports tables, widen async_jobs.status

Revision ID: 006
Revises: 005
Create Date: 2026-12-11 08:30:00+00:00

"""
from __future__ import annotations

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "006"
down_revision: Union[str, Sequence[str], None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create interview_questions and reports tables and widen async_jobs.status."""
    op.create_table(
        "interview_questions",
        sa.Column("candidate_id", sa.UUID(), nullable=False),
        sa.Column("job_id", sa.UUID(), nullable=False),
        sa.Column("question_type", sa.String(length=50), nullable=False),
        sa.Column(
            "difficulty",
            sa.String(length=20),
            server_default="Medium",
            nullable=False,
        ),
        sa.Column(
            "expected_skill",
            sa.String(length=100),
            server_default="General",
            nullable=False,
        ),
        sa.Column("question_text", sa.Text(), nullable=False),
        sa.Column(
            "is_fallback",
            sa.Boolean(),
            server_default=sa.text("false"),
            nullable=False,
        ),
        sa.Column(
            "id",
            sa.UUID(),
            server_default=sa.text("uuid_generate_v4()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["candidate_id"],
            ["candidates.id"],
            name="fk_interview_questions_candidate_id_candidates",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name="fk_interview_questions_job_id_jobs",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_interview_questions_candidate_job",
        "interview_questions",
        ["candidate_id", "job_id"],
        unique=False,
    )
    op.create_index(
        "idx_interview_questions_candidate_id",
        "interview_questions",
        ["candidate_id"],
        unique=False,
    )
    op.create_index(
        "idx_interview_questions_job_id",
        "interview_questions",
        ["job_id"],
        unique=False,
    )

    op.create_table(
        "reports",
        sa.Column("recruiter_id", sa.UUID(), nullable=False),
        sa.Column("job_id", sa.UUID(), nullable=True),
        sa.Column("report_type", sa.String(length=20), nullable=False),
        sa.Column(
            "status",
            sa.String(length=30),
            server_default="PENDING",
            nullable=False,
        ),
        sa.Column("file_url", sa.Text(), nullable=True),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "id",
            sa.UUID(),
            server_default=sa.text("uuid_generate_v4()"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["recruiter_id"],
            ["users.id"],
            name="fk_reports_recruiter_id_users",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["job_id"],
            ["jobs.id"],
            name="fk_reports_job_id_jobs",
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "idx_reports_recruiter_id",
        "reports",
        ["recruiter_id"],
        unique=False,
    )
    op.create_index(
        "idx_reports_job_id",
        "reports",
        ["job_id"],
        unique=False,
    )
    op.create_index(
        "idx_reports_status",
        "reports",
        ["status"],
        unique=False,
    )

    op.alter_column(
        "async_jobs",
        "status",
        existing_type=sa.String(length=20),
        type_=sa.String(length=32),
        existing_nullable=False,
        existing_server_default="PENDING",
    )


def downgrade() -> None:
    """Restore async_jobs.status width and drop reports and interview_questions tables."""
    op.alter_column(
        "async_jobs",
        "status",
        existing_type=sa.String(length=32),
        type_=sa.String(length=20),
        existing_nullable=False,
        existing_server_default="PENDING",
    )

    op.drop_index("idx_reports_status", table_name="reports")
    op.drop_index("idx_reports_job_id", table_name="reports")
    op.drop_index("idx_reports_recruiter_id", table_name="reports")
    op.drop_table("reports")

    op.drop_index("idx_interview_questions_job_id", table_name="interview_questions")
    op.drop_index(
        "idx_interview_questions_candidate_id",
        table_name="interview_questions",
    )
    op.drop_index(
        "idx_interview_questions_candidate_job",
        table_name="interview_questions",
    )
    op.drop_table("interview_questions")
