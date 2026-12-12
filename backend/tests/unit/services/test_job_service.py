from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
import uuid
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.repositories.job_repository import JobRepository
from app.services.job_service import JobService


@pytest.mark.asyncio
async def test_create_and_get_job(async_session: AsyncSession) -> None:
    service = JobService(repository=JobRepository())

    user = User(name="Recruiter", email="recruiter@example.com", password_hash="hash")
    async_session.add(user)
    await async_session.flush()

    job = await service.create_job(async_session, {
        "recruiter_id": user.id,
        "title": "Backend Engineer",
        "description": "Build APIs",
    })

    fetched = await service.get_job(async_session, job.id)
    assert fetched.id == job.id
    assert fetched.title == "Backend Engineer"

    with pytest.raises(Exception):
        await service.get_job(async_session, uuid.uuid4())


@pytest.mark.asyncio
async def test_create_job_generates_embedding_and_handles_failure_mocked() -> None:
    job_id = uuid.uuid4()
    recruiter_id = uuid.uuid4()
    created_job = SimpleNamespace(
        id=job_id,
        recruiter_id=recruiter_id,
        title="ML Engineer",
        description="Build semantic ranking pipelines",
    )
    repo = MagicMock()
    repo.create = AsyncMock(return_value=created_job)
    user_repo = MagicMock()
    user_repo.get_by_id_or_raise = AsyncMock(return_value=SimpleNamespace(id=recruiter_id))
    embedding_service = MagicMock()
    embedding_service.generate_job_embedding = AsyncMock()
    db = AsyncMock()

    service = JobService(
        repository=repo,
        user_repository=user_repo,
        embedding_service=embedding_service,
    )
    job = await service.create_job(
        db,
        {
            "recruiter_id": recruiter_id,
            "title": "ML Engineer",
            "description": "Build semantic ranking pipelines",
        },
    )

    assert job is created_job
    embedding_service.generate_job_embedding.assert_awaited_once_with(
        db,
        job_id,
        "ML Engineer\nBuild semantic ranking pipelines",
        regenerate=True,
    )

    # Non-fatal if embedding fails
    failing_embedding_service = MagicMock()
    failing_embedding_service.generate_job_embedding = AsyncMock(
        side_effect=RuntimeError("embedding error")
    )
    resilient_service = JobService(
        repository=repo,
        user_repository=user_repo,
        embedding_service=failing_embedding_service,
    )
    resilient_job = await resilient_service.create_job(
        db,
        {
            "recruiter_id": recruiter_id,
            "title": "ML Engineer",
            "description": "Build semantic ranking pipelines",
        },
    )
    assert resilient_job is created_job


@pytest.mark.asyncio
async def test_update_job_regenerates_embedding_only_when_text_changes_mocked() -> None:
    job_id = uuid.uuid4()
    existing_job = SimpleNamespace(
        id=job_id,
        title="Backend Engineer",
        description="FastAPI",
        status="draft",
    )

    async def fake_update(_db: object, job_obj: SimpleNamespace, data: dict[str, object]) -> SimpleNamespace:
        for k, v in data.items():
            setattr(job_obj, k, v)
        return job_obj

    repo = MagicMock()
    repo.get_by_id_or_raise = AsyncMock(return_value=existing_job)
    repo.update = AsyncMock(side_effect=fake_update)
    user_repo = MagicMock()
    embedding_service = MagicMock()
    embedding_service.generate_job_embedding = AsyncMock()
    db = AsyncMock()

    service = JobService(
        repository=repo,
        user_repository=user_repo,
        embedding_service=embedding_service,
    )

    # Status-only update should not regenerate embedding
    await service.update_job(db, job_id, {"status": "published"})
    embedding_service.generate_job_embedding.assert_not_awaited()

    # Title/description update should regenerate embedding
    await service.update_job(db, job_id, {"description": "FastAPI + PostgreSQL"})
    embedding_service.generate_job_embedding.assert_awaited_once_with(
        db,
        job_id,
        "Backend Engineer\nFastAPI + PostgreSQL",
        regenerate=True,
    )
