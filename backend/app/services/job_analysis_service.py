from __future__ import annotations

from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from ai_engine.extractors.skill_extractor import SkillExtractor
from app.models.job import Job
from app.models.job_skill import JobSkill
from app.repositories.job_skill_repository import JobSkillRepository
from app.repositories.skill_repository import SkillRepository


class SkillExtractorProtocol(Protocol):
    def extract(self, text: str) -> list[str]: ...


class JobAnalysisService:
    def __init__(
        self,
        skill_extractor: SkillExtractorProtocol | None = None,
        skill_repository: SkillRepository | None = None,
        job_skill_repository: JobSkillRepository | None = None,
    ) -> None:
        self.skill_extractor = skill_extractor or SkillExtractor()
        self.skill_repository = skill_repository or SkillRepository()
        self.job_skill_repository = job_skill_repository or JobSkillRepository()

    async def analyze_job(self, db: AsyncSession, job: Job) -> list[str]:
        skills = sorted(set(self.skill_extractor.extract(job.description)))
        existing_associations = await self.job_skill_repository.list_by_job(db, job.id)
        existing_skill_ids = {association.skill_id for association in existing_associations}

        extracted_skill_models = [
            await self.skill_repository.get_or_create(db, skill_name=name)
            for name in skills
        ]
        extracted_skill_ids = {skill.id for skill in extracted_skill_models}

        for association in existing_associations:
            if association.skill_id not in extracted_skill_ids:
                await db.delete(association)

        for skill in extracted_skill_models:
            if skill.id not in existing_skill_ids:
                db.add(JobSkill(job_id=job.id, skill_id=skill.id))

        await db.flush()
        return skills