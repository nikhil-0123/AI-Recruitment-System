from __future__ import annotations

from types import SimpleNamespace
from uuid import UUID, uuid5, NAMESPACE_URL

import pytest

from app.services.job_analysis_service import JobAnalysisService


class FakeExtractor:
    def extract(self, text: str) -> list[str]:
        return ["Python", "PostgreSQL", "Python"]


class FakeSkillRepository:
    async def get_or_create(self, db: object, skill_name: str) -> SimpleNamespace:
        return SimpleNamespace(id=uuid5(NAMESPACE_URL, skill_name), skill_name=skill_name)


class FakeJobSkillRepository:
    def __init__(self) -> None:
        self.associations = [
            SimpleNamespace(skill_id=uuid5(NAMESPACE_URL, "Python")),
            SimpleNamespace(skill_id=uuid5(NAMESPACE_URL, "LegacySkill")),
        ]

    async def list_by_job(self, db: object, job_id: UUID) -> list[SimpleNamespace]:
        return self.associations


class FakeSession:
    def __init__(self) -> None:
        self.added: list[object] = []
        self.deleted: list[object] = []
        self.flushed = False

    def add(self, instance: object) -> None:
        self.added.append(instance)

    async def delete(self, instance: object) -> None:
        self.deleted.append(instance)

    async def flush(self) -> None:
        self.flushed = True


@pytest.mark.asyncio
async def test_analyze_job_syncs_normalized_skills_idempotently() -> None:
    session = FakeSession()
    job = SimpleNamespace(id=uuid5(NAMESPACE_URL, "job"), description="Python and PostgreSQL")
    job_skill_repository = FakeJobSkillRepository()
    service = JobAnalysisService(
        skill_extractor=FakeExtractor(),
        skill_repository=FakeSkillRepository(),
        job_skill_repository=job_skill_repository,
    )

    skills = await service.analyze_job(session, job)

    assert skills == ["PostgreSQL", "Python"]
    assert len(session.added) == 1
    assert session.added[0].skill_id == uuid5(NAMESPACE_URL, "PostgreSQL")
    assert session.added[0].job_id == job.id
    assert session.deleted == [job_skill_repository.associations[1]]
    assert session.flushed is True