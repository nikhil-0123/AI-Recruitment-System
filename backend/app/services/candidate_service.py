from __future__ import annotations

from decimal import Decimal
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.candidate import Candidate
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.pagination import PageParams
from app.repositories.sort import SortOrder, SortParams


class CandidateService:
    def __init__(self, repository: CandidateRepository | None = None) -> None:
        self.repository = repository or CandidateRepository()

    async def create_candidate(self, db: AsyncSession, candidate_data: dict[str, Any]) -> Candidate:
        sanitized_data = {k: v for k, v in candidate_data.items() if v is not None}
        return await self.repository.create(db, sanitized_data)

    async def get_candidate(self, db: AsyncSession, candidate_id: object) -> Candidate:
        return await self.repository.get_by_id_or_raise(db, candidate_id)

    async def get_candidate_detail(
        self,
        db: AsyncSession,
        candidate_id: object,
    ) -> dict[str, Any]:
        """Retrieve a candidate along with linked skills, resumes, and scores."""
        candidate = await self.get_candidate(db, candidate_id)
        skills = await self.repository.list_skill_names(db, candidate.id)
        resumes = await self.repository.list_resumes(db, candidate.id)
        score_rows = await self.repository.list_scores_with_job_title(db, candidate.id)
        scores = [
            {
                "id": score.id,
                "job_id": score.job_id,
                "job_title": job_title,
                "skill_score": float(score.skill_score) if score.skill_score is not None else None,
                "experience_score": (
                    float(score.experience_score) if score.experience_score is not None else None
                ),
                "education_score": (
                    float(score.education_score) if score.education_score is not None else None
                ),
                "semantic_score": (
                    float(score.semantic_score) if score.semantic_score is not None else None
                ),
                "ai_score": float(score.ai_score) if score.ai_score is not None else None,
                "final_score": float(score.final_score) if score.final_score is not None else None,
                "rank_position": score.rank_position,
                "matched_skills": score.matched_skills,
                "missing_skills": score.missing_skills,
                "recommendation": score.recommendation,
                "created_at": score.created_at,
            }
            for score, job_title in score_rows
        ]
        return {
            "candidate": candidate,
            "skills": skills,
            "resumes": resumes,
            "scores": scores,
        }

    async def list_candidates(
        self,
        db: AsyncSession,
        page: int = 1,
        page_size: int = 25,
        sort_desc: bool = True,
    ) -> tuple[list[Candidate], int]:
        sort_params = SortParams(
            sort_by="created_at",
            sort_order=SortOrder.DESC if sort_desc else SortOrder.ASC,
        )
        page_params = PageParams(page=page, page_size=page_size)
        paginated = await self.repository.list(
            db,
            sort_params=sort_params,
            page_params=page_params,
        )
        return paginated.items, paginated.total

    async def search_candidates(
        self,
        db: AsyncSession,
        *,
        skill: str | None = None,
        min_experience: float | None = None,
        q: str | None = None,
        page: int = 1,
        page_size: int = 25,
    ) -> tuple[list[Candidate], int]:
        """Search candidates with optional skill, minimum experience, and text filters."""
        paginated = await self.repository.search_candidates(
            db,
            skill=skill,
            min_experience=min_experience,
            q=q,
            page=page,
            page_size=page_size,
        )
        return paginated.items, paginated.total

    async def update_candidate_from_parsing(
        self,
        db: AsyncSession,
        candidate_id: object,
        contacts: dict[str, Any],
        skills: list[str],
        *,
        experience_years: float | None = None,
        education: str | None = None,
        skill_categories: dict[str, str] | None = None,
    ) -> Candidate:
        from app.repositories.candidate_skill_repository import CandidateSkillRepository
        from app.repositories.skill_repository import SkillRepository

        candidate = await self.get_candidate(db, candidate_id)

        update_data: dict[str, Any] = {}
        if contacts.get("email") and not candidate.email:
            update_data["email"] = contacts["email"]
        if contacts.get("phone") and not candidate.phone:
            update_data["phone"] = contacts["phone"]
        if contacts.get("linkedin") and not candidate.linkedin_url:
            update_data["linkedin_url"] = contacts["linkedin"]
        if experience_years is not None and candidate.experience_years is None:
            update_data["experience_years"] = Decimal(str(experience_years))
        if education and candidate.education is None:
            update_data["education"] = education

        if update_data:
            candidate = await self.repository.update(db, candidate, update_data)

        skill_repo = SkillRepository()
        cs_repo = CandidateSkillRepository()
        categories = skill_categories or {}

        for skill_val in skills:
            category = categories.get(skill_val, "extracted")
            skill = await skill_repo.get_or_create(db, skill_name=skill_val, category=category)
            existing_cs = await cs_repo.get_by_candidate_and_skill(db, candidate.id, skill.id)
            if not existing_cs:
                await cs_repo.create(db, {"candidate_id": candidate.id, "skill_id": skill.id})

        return candidate
