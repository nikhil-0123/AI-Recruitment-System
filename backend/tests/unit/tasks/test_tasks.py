from __future__ import annotations

import pytest
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.async_job import AsyncJob
from app.tasks.tasks import generate_ranking_task


class DummyRequest:
    id = "test-task-id"


class DummyTask:
    request = DummyRequest()


@pytest.mark.asyncio
async def test_generate_ranking_task_success(monkeypatch, async_session: AsyncSession) -> None:
    async_job_id = str(uuid4())
    job_id = str(uuid4())

    async_job = AsyncJob(
        id=async_job_id,
        job_type="ranking_generate",
        entity_type="job",
        entity_id=job_id,
        status="PENDING",
        payload_json={"job_id": job_id},
    )
    async_session.add(async_job)
    await async_session.flush()

    class FakeRankingService:
        async def generate_ranking(self, db, jid):
            assert str(jid) == job_id

    def fake_get_db_context():
        class DummyContext:
            async def __aenter__(self_inner):
                return async_session

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return DummyContext()

    monkeypatch.setattr("app.db.database.get_db_context", lambda: fake_get_db_context())
    monkeypatch.setattr("app.services.ranking_service.RankingService", lambda: FakeRankingService())
    monkeypatch.setattr("app.tasks.tasks.generate_ranking_task", DummyTask())

    # Patch the event loop to return the coroutine so we can await it in this async test
    class DummyLoop:
        def run_until_complete(self, coro):
            return coro
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    result_coro = generate_ranking_task(async_job_id, job_id)
    result = await result_coro
    assert result["status"] == "completed"

    refreshed = await async_session.get(AsyncJob, async_job_id)
    assert refreshed is not None
    assert refreshed.status == "COMPLETED"
    assert refreshed.result_json == {"message": "ranking_complete"}
    assert refreshed.celery_task_id == "test-task-id"


@pytest.mark.asyncio
async def test_generate_ranking_task_failure(monkeypatch, async_session: AsyncSession) -> None:
    async_job_id = str(uuid4())
    job_id = str(uuid4())

    async_job = AsyncJob(
        id=async_job_id,
        job_type="ranking_generate",
        entity_type="job",
        entity_id=job_id,
        status="PENDING",
        payload_json={"job_id": job_id},
    )
    async_session.add(async_job)
    await async_session.flush()

    class FakeRankingService:
        async def generate_ranking(self, db, jid):
            raise RuntimeError("ranking failed")

    def fake_get_db_context():
        class DummyContext:
            async def __aenter__(self_inner):
                return async_session

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return DummyContext()

    monkeypatch.setattr("app.db.database.get_db_context", lambda: fake_get_db_context())
    monkeypatch.setattr("app.services.ranking_service.RankingService", lambda: FakeRankingService())
    monkeypatch.setattr("app.tasks.tasks.generate_ranking_task", DummyTask())

    # Patch the event loop to return the coroutine so we can await it in this async test
    class DummyLoop:
        def run_until_complete(self, coro):
            return coro
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    with pytest.raises(RuntimeError, match="ranking failed"):
        await generate_ranking_task(async_job_id, job_id)

    refreshed = await async_session.get(AsyncJob, async_job_id)
    assert refreshed is not None
    assert refreshed.status == "FAILED"
    assert refreshed.error_message == "ranking failed"


def test_generate_ranking_task_celery_not_configured(monkeypatch) -> None:
    import importlib
    import app.tasks.tasks
    import app.tasks.celery_app
    
    # Mock celery_app as None
    monkeypatch.setattr(app.tasks.celery_app, "celery_app", None)
    
    # Reload the tasks module to evaluate the 'else' block
    importlib.reload(app.tasks.tasks)
    
    try:
        with pytest.raises(RuntimeError, match="Celery is not configured"):
            # Use the correct intended signature for the task
            app.tasks.tasks.generate_ranking_task("dummy_async_job_id", "dummy_job_id")
    finally:
        # Restore original state so subsequent tests don't fail
        monkeypatch.undo()
        importlib.reload(app.tasks.tasks)


def test_task_retry_configuration() -> None:
    import app.tasks.tasks as tasks_module

    assert tasks_module.parse_resume_task.max_retries == 2
    assert tasks_module.generate_ranking_task.max_retries == 2
    assert tasks_module.generate_ai_artifacts_task.max_retries == 3
    assert tasks_module._compute_backoff_seconds(0) == 30
    assert tasks_module._compute_backoff_seconds(1) == 60
    assert tasks_module._compute_backoff_seconds(2) == 120


@pytest.mark.asyncio
async def test_generate_ranking_task_retry_and_backoff_mocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from celery.exceptions import Retry
    import app.tasks.tasks as tasks_module

    async_job_id = str(uuid4())
    job_id = str(uuid4())
    job_obj = SimpleNamespace(
        id=async_job_id,
        status="PENDING",
        attempts=0,
        started_at=None,
        completed_at=None,
        celery_task_id=None,
        error_message=None,
        result_json=None,
    )

    fake_db = AsyncMock()
    fake_db.get = AsyncMock(return_value=job_obj)

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return fake_db

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class FailingRankingService:
        async def generate_ranking(self, _db: object, _jid: object) -> None:
            raise ConnectionError("transient db error")

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    retry_mock = MagicMock(side_effect=Retry("retry ranking"))
    monkeypatch.setattr(tasks_module.generate_ranking_task, "retry", retry_mock)
    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.ranking_service.RankingService", lambda: FailingRankingService())
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    with pytest.raises(Retry):
        await tasks_module.generate_ranking_task(async_job_id, job_id)

    assert job_obj.status == "RETRYING"
    assert job_obj.attempts == 1
    assert job_obj.error_message == "transient db error"
    retry_mock.assert_called_once()
    assert retry_mock.call_args.kwargs["countdown"] == 30


@pytest.mark.asyncio
async def test_generate_ai_artifacts_task_retry_and_backoff_mocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from celery.exceptions import Retry
    import app.tasks.tasks as tasks_module

    async_job_id = str(uuid4())
    job_obj = SimpleNamespace(id=async_job_id, status="PENDING", attempts=0)

    job_svc = MagicMock()
    job_svc.get_job = AsyncMock(return_value=job_obj)
    job_svc.update_job = AsyncMock()

    pipeline_svc = MagicMock()
    pipeline_svc.execute_pipeline = AsyncMock(side_effect=TimeoutError("Gemini timeout"))

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return AsyncMock()

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    retry_mock = MagicMock(side_effect=Retry("retry ai"))
    monkeypatch.setattr(tasks_module.generate_ai_artifacts_task, "retry", retry_mock)
    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.async_job_service.AsyncJobService", lambda: job_svc)
    monkeypatch.setattr("app.services.ai_pipeline_service.AIPipelineService", lambda: pipeline_svc)
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    with pytest.raises(Retry):
        await tasks_module.generate_ai_artifacts_task(async_job_id, str(uuid4()), str(uuid4()))

    assert job_obj.attempts == 1
    assert job_svc.update_job.call_args_list[-1].kwargs["status"] == "RETRYING"
    retry_mock.assert_called_once()
    assert retry_mock.call_args.kwargs["countdown"] == 30
