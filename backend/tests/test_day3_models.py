from __future__ import annotations

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

import app.models  # noqa: F401
from app.db.base import Base


def test_day3_tables_registered() -> None:
    expected = {
        "users",
        "candidates",
        "jobs",
        "resumes",
        "skills",
        "candidate_skills",
        "job_skills",
        "candidate_embeddings",
        "job_embeddings",
        "candidate_scores",
        "audit_logs",
    }
    # async_jobs table introduced in Sprint 5 Phase 2
    expected.add("async_jobs")
    # ai_summaries table introduced in Sprint 6
    expected.add("ai_summaries")
    # interview_questions and reports tables introduced in Milestone 1
    expected.add("interview_questions")
    expected.add("reports")

    assert set(Base.metadata.tables) == expected


def test_skill_unique_index() -> None:
    skills = Base.metadata.tables["skills"]
    index = next(
        idx for idx in skills.indexes if idx.name == "idx_skills_skill_name"
    )

    assert index.unique is True
    assert list(index.columns.keys()) == ["skill_name"]


def test_candidate_score_xai_fields_and_constraints() -> None:
    scores = Base.metadata.tables["candidate_scores"]

    assert isinstance(scores.c.matched_skills.type, JSONB)
    assert isinstance(scores.c.missing_skills.type, JSONB)
    assert scores.c.recommendation.type.__class__.__name__ == "Text"

    assert any(
        isinstance(constraint, sa.UniqueConstraint)
        and constraint.name == "uq_candidate_scores_candidate_job"
        for constraint in scores.constraints
    )

    assert any(
        isinstance(constraint, sa.CheckConstraint)
        and constraint.name == "ck_candidate_scores_rank_positive"
        for constraint in scores.constraints
    )

    assert any(
        isinstance(constraint, sa.CheckConstraint)
        and constraint.name == "ck_candidate_scores_final_score"
        for constraint in scores.constraints
    )

    index_names = {idx.name for idx in scores.indexes}
    assert "idx_candidate_scores_job_rank" in index_names


def test_candidate_embedding_vector_indexes() -> None:
    embeddings = Base.metadata.tables["candidate_embeddings"]

    assert embeddings.c.embedding.type.__class__.__name__ == "VECTOR"
    assert any(idx.name == "idx_candidate_embeddings_candidate_id" for idx in embeddings.indexes)
    assert any(idx.name == "idx_candidate_vector" for idx in embeddings.indexes)


def test_job_embedding_vector_indexes() -> None:
    embeddings = Base.metadata.tables["job_embeddings"]

    assert embeddings.c.embedding.type.__class__.__name__ == "VECTOR"
    assert any(idx.name == "idx_job_embeddings_job_id" for idx in embeddings.indexes)
    assert any(idx.name == "idx_job_vector" for idx in embeddings.indexes)


def test_interview_questions_schema_and_indexes() -> None:
    table = Base.metadata.tables["interview_questions"]

    assert table.c.candidate_id.nullable is False
    assert table.c.job_id.nullable is False
    assert isinstance(table.c.question_type.type, sa.String)
    assert table.c.question_type.type.length == 50
    assert isinstance(table.c.difficulty.type, sa.String)
    assert table.c.difficulty.type.length == 20
    assert isinstance(table.c.expected_skill.type, sa.String)
    assert table.c.expected_skill.type.length == 100
    assert table.c.question_text.type.__class__.__name__ == "Text"
    assert table.c.is_fallback.nullable is False

    fk_targets = {fk.column.table.name: fk.ondelete for fk in table.foreign_keys}
    assert fk_targets == {"candidates": "CASCADE", "jobs": "CASCADE"}

    index_columns = {str(idx.name): list(idx.columns.keys()) for idx in table.indexes}
    assert index_columns["idx_interview_questions_candidate_job"] == ["candidate_id", "job_id"]
    assert index_columns["idx_interview_questions_candidate_id"] == ["candidate_id"]
    assert index_columns["idx_interview_questions_job_id"] == ["job_id"]


def test_reports_schema_and_indexes() -> None:
    table = Base.metadata.tables["reports"]

    assert table.c.recruiter_id.nullable is False
    assert table.c.job_id.nullable is True
    assert isinstance(table.c.report_type.type, sa.String)
    assert table.c.report_type.type.length == 20
    assert isinstance(table.c.status.type, sa.String)
    assert table.c.status.type.length == 30
    assert table.c.file_url.nullable is True
    assert table.c.generated_at.nullable is True
    assert getattr(table.c.generated_at.type, "timezone", False) is True

    fk_targets = {fk.column.table.name: fk.ondelete for fk in table.foreign_keys}
    assert fk_targets == {"users": "CASCADE", "jobs": "SET NULL"}

    index_columns = {str(idx.name): list(idx.columns.keys()) for idx in table.indexes}
    assert index_columns["idx_reports_recruiter_id"] == ["recruiter_id"]
    assert index_columns["idx_reports_job_id"] == ["job_id"]
    assert index_columns["idx_reports_status"] == ["status"]


def test_async_job_status_length_widened() -> None:
    table = Base.metadata.tables["async_jobs"]
    assert isinstance(table.c.status.type, sa.String)
    assert table.c.status.type.length == 32
