from __future__ import annotations

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.cache import CacheService
from app.core.enums import JobStatus, RecommendationType, ResumeStatus
from app.models.candidate import Candidate
from app.models.candidate_score import CandidateScore
from app.models.candidate_skill import CandidateSkill
from app.models.job import Job
from app.models.job_skill import JobSkill
from app.models.resume import Resume
from app.models.skill import Skill

DASHBOARD_CACHE_KEY = "analytics:dashboard"
FUNNEL_CACHE_KEY = "analytics:funnel"
SKILLS_CACHE_KEY_PREFIX = "analytics:skills"

SHORTLISTED_RECOMMENDATIONS: tuple[str, ...] = (
    RecommendationType.HIGHLY_RECOMMENDED.value,
    RecommendationType.RECOMMENDED.value,
)

RECOMMENDATION_LABELS: tuple[str, ...] = (
    RecommendationType.HIGHLY_RECOMMENDED.value,
    RecommendationType.RECOMMENDED.value,
    RecommendationType.CONSIDER.value,
    RecommendationType.REJECTED.value,
)


class AnalyticsService:
    """Computes aggregated recruitment analytics with fail-open Redis caching."""

    def __init__(self, cache: CacheService | None = None) -> None:
        self.cache = cache or CacheService()

    async def _scalar_int(self, db: AsyncSession, stmt: Any) -> int:
        result = await db.execute(stmt)
        value = result.scalar_one_or_none()
        return int(value or 0)

    async def _query_top_skills(
        self,
        db: AsyncSession,
        link_model: type[CandidateSkill] | type[JobSkill],
        limit: int,
    ) -> list[dict[str, Any]]:
        count_expr = func.count(link_model.id)
        stmt = (
            select(Skill.skill_name, count_expr.label("skill_count"))
            .join(link_model, link_model.skill_id == Skill.id)
            .group_by(Skill.id, Skill.skill_name)
            .order_by(count_expr.desc(), Skill.skill_name.asc())
            .limit(limit)
        )
        result = await db.execute(stmt)
        return [
            {"skill_name": str(row[0]), "count": int(row[1])}
            for row in result.all()
        ]

    async def get_dashboard(self, db: AsyncSession) -> dict[str, Any]:
        """Return high-level KPI counts, average score, and recommendation distribution."""
        cached = await self.cache.get_json(DASHBOARD_CACHE_KEY)
        if isinstance(cached, dict):
            return cached

        total_jobs = await self._scalar_int(db, select(func.count(Job.id)))
        active_jobs = await self._scalar_int(
            db,
            select(func.count(Job.id)).where(
                func.lower(Job.status) == JobStatus.ACTIVE.value
            ),
        )
        total_candidates = await self._scalar_int(db, select(func.count(Candidate.id)))
        total_resumes = await self._scalar_int(db, select(func.count(Resume.id)))
        parsed_resumes = await self._scalar_int(
            db,
            select(func.count(Resume.id)).where(
                func.lower(Resume.parsing_status) == ResumeStatus.COMPLETED.value
            ),
        )

        avg_result = await db.execute(select(func.avg(CandidateScore.final_score)))
        avg_raw = avg_result.scalar_one_or_none()
        average_final_score = round(float(avg_raw), 2) if avg_raw is not None else 0.0

        dist_result = await db.execute(
            select(CandidateScore.recommendation, func.count(CandidateScore.id))
            .group_by(CandidateScore.recommendation)
        )
        distribution: dict[str, int] = {label: 0 for label in RECOMMENDATION_LABELS}
        for label, count in dist_result.all():
            if label in distribution:
                distribution[str(label)] += int(count or 0)

        payload: dict[str, Any] = {
            "total_jobs": total_jobs,
            "active_jobs": active_jobs,
            "total_candidates": total_candidates,
            "total_resumes": total_resumes,
            "parsed_resumes": parsed_resumes,
            "average_final_score": average_final_score,
            "recommendation_distribution": distribution,
        }
        await self.cache.set_json(DASHBOARD_CACHE_KEY, payload)
        return payload

    async def get_funnel(self, db: AsyncSession) -> dict[str, int]:
        """Return recruitment funnel stage counts from upload through shortlisting."""
        cached = await self.cache.get_json(FUNNEL_CACHE_KEY)
        if isinstance(cached, dict):
            return {k: int(v) for k, v in cached.items()}

        uploaded_resumes = await self._scalar_int(db, select(func.count(Resume.id)))
        parsed_resumes = await self._scalar_int(
            db,
            select(func.count(Resume.id)).where(
                func.lower(Resume.parsing_status) == ResumeStatus.COMPLETED.value
            ),
        )
        ranked_candidates = await self._scalar_int(
            db,
            select(func.count(func.distinct(CandidateScore.candidate_id))),
        )
        shortlisted_candidates = await self._scalar_int(
            db,
            select(func.count(func.distinct(CandidateScore.candidate_id))).where(
                CandidateScore.recommendation.in_(SHORTLISTED_RECOMMENDATIONS)
            ),
        )

        payload: dict[str, int] = {
            "uploaded_resumes": uploaded_resumes,
            "parsed_resumes": parsed_resumes,
            "ranked_candidates": ranked_candidates,
            "shortlisted_candidates": shortlisted_candidates,
        }
        await self.cache.set_json(FUNNEL_CACHE_KEY, payload)
        return payload

    async def get_skills(
        self,
        db: AsyncSession,
        limit: int = 10,
    ) -> dict[str, list[dict[str, Any]]]:
        """Return top candidate skills and top job skills ranked by frequency."""
        if limit < 1:
            raise ValueError("limit must be at least 1")

        cache_key = f"{SKILLS_CACHE_KEY_PREFIX}:{limit}"
        cached = await self.cache.get_json(cache_key)
        if isinstance(cached, dict):
            return cached

        top_candidate_skills = await self._query_top_skills(db, CandidateSkill, limit)
        top_job_skills = await self._query_top_skills(db, JobSkill, limit)

        payload: dict[str, list[dict[str, Any]]] = {
            "top_candidate_skills": top_candidate_skills,
            "top_job_skills": top_job_skills,
        }
        await self.cache.set_json(cache_key, payload)
        return payload
