from __future__ import annotations

import uuid
from typing import Any

import sqlalchemy as sa
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.interview_question import InterviewQuestion
from app.repositories.base import BaseRepository
from app.repositories.exceptions import DatabaseError


class InterviewQuestionRepository(BaseRepository[InterviewQuestion]):
    """Repository for managing persisted interview questions per candidate and job."""

    def __init__(self) -> None:
        super().__init__(InterviewQuestion)

    async def list_by_candidate_and_job(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
        job_id: uuid.UUID,
    ) -> list[InterviewQuestion]:
        try:
            query = (
                select(InterviewQuestion)
                .where(
                    InterviewQuestion.candidate_id == candidate_id,
                    InterviewQuestion.job_id == job_id,
                )
                .order_by(InterviewQuestion.created_at.asc(), InterviewQuestion.id.asc())
            )
            result = await db.execute(query)
            return list(result.scalars().all())
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc

    async def replace_for_candidate_and_job(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
        job_id: uuid.UUID,
        questions: list[dict[str, Any]],
    ) -> list[InterviewQuestion]:
        try:
            await db.execute(
                sa.delete(InterviewQuestion).where(
                    InterviewQuestion.candidate_id == candidate_id,
                    InterviewQuestion.job_id == job_id,
                )
            )
            records = [
                InterviewQuestion(
                    candidate_id=candidate_id,
                    job_id=job_id,
                    question_type=str(item["question_type"]),
                    difficulty=str(item.get("difficulty") or "Medium"),
                    expected_skill=str(item.get("expected_skill") or "General"),
                    question_text=str(item["question_text"]),
                    is_fallback=bool(item.get("is_fallback", False)),
                )
                for item in questions
            ]
            if records:
                db.add_all(records)
            await db.flush()
            return records
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc
