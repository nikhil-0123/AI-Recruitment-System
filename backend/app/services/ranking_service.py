from __future__ import annotations

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ai_engine.matching.skill_gap_service import SkillGapService
from app.models.candidate_score import CandidateScore
from app.models.candidate_skill import CandidateSkill
from app.models.job_skill import JobSkill
from app.models.skill import Skill
from app.repositories.ai_summary_repository import AISummaryRepository
from app.repositories.candidate_score_repository import CandidateScoreRepository
from app.services.embedding_service import EmbeddingService
from app.services.matching_service import MatchingService

_RECOMMENDATION_AI_SCORES: dict[str, float] = {
    "Highly Recommended": 95.0,
    "Recommended": 80.0,
    "Consider": 60.0,
    "Rejected": 25.0,
}


class RankingService:
    def __init__(
        self,
        embedding_service: EmbeddingService | None = None,
        matching_service: MatchingService | None = None,
        repository: CandidateScoreRepository | None = None,
        skill_gap_service: SkillGapService | None = None,
        ai_summary_repository: AISummaryRepository | None = None,
    ) -> None:
        self.embedding_service = embedding_service or EmbeddingService()
        self.matching_service = matching_service or MatchingService()
        self.repository = repository or CandidateScoreRepository()
        self.skill_gap_service = skill_gap_service or SkillGapService()
        self.ai_summary_repository = ai_summary_repository or AISummaryRepository()

    async def calculate_candidate_score(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
        job_id: uuid.UUID,
    ) -> CandidateScore:
        candidate_embedding = await self.embedding_service.get_candidate_embedding(db, candidate_id)
        job_embedding = await self.embedding_service.get_job_embedding(db, job_id)

        semantic_score = await self.matching_service.compute_semantic_score(
            candidate_embedding.embedding if candidate_embedding else [],
            job_embedding.embedding if job_embedding else [],
        )
        skill_score = await self.matching_service.compute_skill_score(db, candidate_id, job_id)
        experience_score = await self.matching_service.compute_experience_score(db, candidate_id, job_id)
        education_score = await self.matching_service.compute_education_score(db, candidate_id, job_id)

        candidate_skills = await self._load_candidate_skill_names(db, candidate_id)
        job_skills = await self._load_job_skill_names(db, job_id)
        skill_gap = self.skill_gap_service.analyze(candidate_skills, job_skills)

        ai_score = await self._compute_ai_score(
            db,
            candidate_id=candidate_id,
            job_id=job_id,
            skill_score=skill_score,
            semantic_score=semantic_score,
        )

        final_score = round(
            (semantic_score * 0.35)
            + (skill_score * 0.25)
            + (experience_score * 0.20)
            + (education_score * 0.10)
            + (ai_score * 0.10),
            2,
        )
        recommendation = self._assign_recommendation(final_score)

        return await self.repository.upsert(
            db,
            candidate_id=candidate_id,
            job_id=job_id,
            skill_score=skill_score,
            experience_score=experience_score,
            education_score=education_score,
            semantic_score=semantic_score,
            ai_score=ai_score,
            final_score=final_score,
            rank_position=1,
            matched_skills=skill_gap.matching_skills,
            missing_skills=skill_gap.missing_skills,
            recommendation=recommendation,
        )

    async def _load_candidate_skill_names(
        self,
        db: AsyncSession,
        candidate_id: uuid.UUID,
    ) -> list[str]:
        result = await db.execute(
            select(Skill.skill_name)
            .join(CandidateSkill, CandidateSkill.skill_id == Skill.id)
            .where(CandidateSkill.candidate_id == candidate_id)
        )
        return list(result.scalars().all())

    async def _load_job_skill_names(
        self,
        db: AsyncSession,
        job_id: uuid.UUID,
    ) -> list[str]:
        result = await db.execute(
            select(Skill.skill_name)
            .join(JobSkill, JobSkill.skill_id == Skill.id)
            .where(JobSkill.job_id == job_id)
        )
        return list(result.scalars().all())

    async def _compute_ai_score(
        self,
        db: AsyncSession,
        *,
        candidate_id: uuid.UUID,
        job_id: uuid.UUID,
        skill_score: float,
        semantic_score: float,
    ) -> float:
        ai_summary = await self.ai_summary_repository.get_by_candidate_and_job(
            db, candidate_id, job_id
        )
        if ai_summary is not None and ai_summary.recommendation in _RECOMMENDATION_AI_SCORES:
            return _RECOMMENDATION_AI_SCORES[ai_summary.recommendation]
        return round((skill_score * 0.6) + (semantic_score * 0.4), 2)

    async def get_score_breakdown(
        self,
        db: AsyncSession,
        job_id: uuid.UUID,
        candidate_id: uuid.UUID,
    ) -> CandidateScore | None:
        return await self.repository.get_by_candidate_and_job(db, candidate_id, job_id)

    async def generate_ranking(self, db: AsyncSession, job_id: uuid.UUID) -> None:
        """Orchestrate ranking generation for a job by computing scores for all candidates
        and assigning rank positions. Idempotent if candidate_scores are upserted by
        (candidate_id, job_id).
        """
        # gather candidate ids
        from sqlalchemy import select
        from app.models.candidate import Candidate
        from app.models.candidate_score import CandidateScore

        result = await db.execute(select(Candidate.id))
        candidate_ids = [row[0] for row in result.fetchall()]

        for candidate_id in candidate_ids:
            await self.calculate_candidate_score(db, candidate_id, job_id)

        # Assign rank positions
        scores_result = await db.execute(select(CandidateScore).where(CandidateScore.job_id == job_id))
        scores = list(scores_result.scalars().all())
        # sort by final_score desc, then candidate_id asc
        scores.sort(key=lambda s: (-float(s.final_score or 0.0), str(s.candidate_id)))
        for idx, score in enumerate(scores, start=1):
            score.rank_position = idx
        await db.flush()

    def _assign_recommendation(self, final_score: float) -> str:
        if final_score >= 85:
            return "Highly Recommended"
        if final_score >= 65:
            return "Recommended"
        if final_score >= 45:
            return "Consider"
        return "Rejected"
