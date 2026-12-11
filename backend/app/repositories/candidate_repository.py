from __future__ import annotations

from decimal import Decimal
from typing import Any, Iterable, Optional

import sqlalchemy as sa
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.candidate import Candidate
from app.models.candidate_score import CandidateScore
from app.models.candidate_skill import CandidateSkill
from app.models.job import Job
from app.models.resume import Resume
from app.models.skill import Skill
from app.repositories.base import BaseRepository
from app.repositories.exceptions import DatabaseError, NotFoundError
from app.repositories.pagination import PageParams, PaginatedResult


class CandidateRepository(BaseRepository[Candidate]):
    def __init__(self) -> None:
        super().__init__(Candidate)

    async def get_by_id_or_raise(
        self,
        db: AsyncSession,
        candidate_id: object,
    ) -> Candidate:
        candidate = await self.get_by_id(db, candidate_id)
        if candidate is None:
            raise NotFoundError("Candidate", candidate_id)
        return candidate

    async def list_by_emails(
        self,
        db: AsyncSession,
        emails: Iterable[str],
    ) -> list[Candidate]:
        query = select(Candidate).where(Candidate.email.in_(emails))
        result = await db.execute(query)
        return list(result.scalars().all())

    async def get_by_email(
        self,
        db: AsyncSession,
        email: str,
    ) -> Optional[Candidate]:
        query = select(Candidate).where(Candidate.email == email)
        result = await db.execute(query)
        return result.scalars().first()

    async def search_candidates(
        self,
        db: AsyncSession,
        *,
        skill: str | None = None,
        min_experience: float | None = None,
        q: str | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> PaginatedResult[Candidate]:
        """Search candidates by skill, minimum experience, and name/email query."""
        page_params = PageParams(page=page, page_size=page_size)
        conditions: list[Any] = []

        if skill and skill.strip():
            skill_term = f"%{skill.strip()}%"
            skill_subq = (
                select(CandidateSkill.candidate_id)
                .join(Skill, CandidateSkill.skill_id == Skill.id)
                .where(Skill.skill_name.ilike(skill_term))
            )
            conditions.append(Candidate.id.in_(skill_subq))

        if min_experience is not None:
            conditions.append(Candidate.experience_years >= Decimal(str(min_experience)))

        if q and q.strip():
            search_term = f"%{q.strip()}%"
            conditions.append(
                or_(
                    Candidate.full_name.ilike(search_term),
                    Candidate.email.ilike(search_term),
                )
            )

        try:
            query = select(Candidate)
            count_query = select(sa.func.count()).select_from(Candidate)
            if conditions:
                clause = and_(*conditions)
                query = query.where(clause)
                count_query = count_query.where(clause)

            query = query.order_by(Candidate.created_at.desc())
            offset = (page_params.page - 1) * page_params.page_size
            result = await db.execute(query.limit(page_params.page_size).offset(offset))
            items = list(result.scalars().all())
            total = int((await db.execute(count_query)).scalar_one())
            return PaginatedResult.create(
                items=items,
                total=total,
                page=page_params.page,
                page_size=page_params.page_size,
            )
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc

    async def list_skill_names(
        self,
        db: AsyncSession,
        candidate_id: object,
    ) -> list[str]:
        """Return sorted skill names associated with a candidate."""
        try:
            query = (
                select(Skill.skill_name)
                .join(CandidateSkill, CandidateSkill.skill_id == Skill.id)
                .where(CandidateSkill.candidate_id == candidate_id)
                .order_by(Skill.skill_name.asc())
            )
            result = await db.execute(query)
            return list(result.scalars().all())
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc

    async def list_resumes(
        self,
        db: AsyncSession,
        candidate_id: object,
    ) -> list[Resume]:
        """Return resumes belonging to a candidate ordered newest-first."""
        try:
            query = (
                select(Resume)
                .where(Resume.candidate_id == candidate_id)
                .order_by(Resume.uploaded_at.desc())
            )
            result = await db.execute(query)
            return list(result.scalars().all())
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc

    async def list_scores_with_job_title(
        self,
        db: AsyncSession,
        candidate_id: object,
    ) -> list[tuple[CandidateScore, str | None]]:
        """Return candidate scores joined with job titles."""
        try:
            query = (
                select(CandidateScore, Job.title)
                .outerjoin(Job, CandidateScore.job_id == Job.id)
                .where(CandidateScore.candidate_id == candidate_id)
                .order_by(CandidateScore.created_at.desc())
            )
            result = await db.execute(query)
            return [(row[0], row[1]) for row in result.all()]
        except sa.exc.SQLAlchemyError as exc:
            raise DatabaseError(str(exc)) from exc
