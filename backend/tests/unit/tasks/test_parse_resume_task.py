from __future__ import annotations

import pytest
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.async_job import AsyncJob
from app.models.resume import Resume
from app.models.candidate import Candidate
from app.tasks.tasks import parse_resume_task


class DummyRequest:
    id = "test-task-id"


class DummyTask:
    request = DummyRequest()


class DummyFile:
    def __enter__(self):
        return self
    def __exit__(self, exc_type, exc_val, exc_tb):
        pass


@pytest.mark.asyncio
async def test_parse_resume_task_success(monkeypatch, async_session: AsyncSession) -> None:
    candidate_id = uuid4()
    candidate = Candidate(
        id=candidate_id,
        full_name="Test User",
        email=None,
        phone=None,
        linkedin_url=None
    )
    async_session.add(candidate)
    
    resume_id = uuid4()
    resume = Resume(
        id=resume_id,
        candidate_id=candidate_id,
        file_name="test.pdf",
        file_url="test.pdf",
        file_type="application/pdf",
        parsing_status="pending"
    )
    async_session.add(resume)
    
    async_job_id = str(uuid4())
    async_job = AsyncJob(
        id=async_job_id,
        job_type="parse_resume",
        entity_type="resume",
        entity_id=str(resume_id),
        status="PENDING"
    )
    async_session.add(async_job)
    await async_session.flush()

    class FakeStorageService:
        async def get_file(self, file_url):
            return DummyFile()

    class FakePdfParser:
        def parse(self, file_obj):
            return "Fake PDF Content"

    class FakeContactExtractor:
        def extract(self, text):
            return {"email": "test@example.com", "phone": "123456789", "linkedin": None}

    class FakeSkillExtractor:
        def extract(self, text):
            return ["Python", "AWS"]

    def fake_get_db_context():
        class DummyContext:
            async def __aenter__(self_inner):
                return async_session
            async def __aexit__(self_inner, exc_type, exc, tb):
                return False
        return DummyContext()

    monkeypatch.setattr("app.db.database.get_db_context", lambda: fake_get_db_context())
    monkeypatch.setattr("app.tasks.tasks.get_storage_service", lambda: FakeStorageService(), raising=False)
    monkeypatch.setattr("app.services.storage_service.get_storage_service", lambda: FakeStorageService())
    monkeypatch.setattr("ai_engine.parsers.pdf_parser.PdfParser", FakePdfParser)
    monkeypatch.setattr("ai_engine.extractors.contact_extractor.ContactExtractor", FakeContactExtractor)
    monkeypatch.setattr("ai_engine.extractors.skill_extractor.SkillExtractor", FakeSkillExtractor)
    monkeypatch.setattr("app.tasks.tasks.parse_resume_task", DummyTask())

    class DummyLoop:
        def run_until_complete(self, coro):
            return coro
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    result_coro = parse_resume_task(async_job_id, str(resume_id))
    result = await result_coro
    assert result["status"] == "completed"

    refreshed_job = await async_session.get(AsyncJob, async_job_id)
    assert refreshed_job is not None
    assert refreshed_job.status == "COMPLETED"
    assert refreshed_job.result_json is not None
    assert refreshed_job.result_json["contacts"]["email"] == "test@example.com"
    assert "Python" in refreshed_job.result_json["skills"]

    refreshed_resume = await async_session.get(Resume, resume_id)
    assert refreshed_resume is not None
    assert refreshed_resume.parsing_status == "COMPLETED"

    refreshed_candidate = await async_session.get(Candidate, candidate_id)
    assert refreshed_candidate is not None
    assert refreshed_candidate.email == "test@example.com"
    assert refreshed_candidate.phone == "123456789"


@pytest.mark.asyncio
async def test_parse_resume_task_profile_skills_and_embedding_mocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from app.tasks import tasks as tasks_module

    cand_id = uuid4()
    resume_id = uuid4()
    async_job_id = str(uuid4())

    job_obj = SimpleNamespace(id=async_job_id, status="PENDING", attempts=0)
    resume_obj = SimpleNamespace(
        id=resume_id,
        candidate_id=cand_id,
        file_name="resume.pdf",
        file_url="resume.pdf",
        file_type="application/pdf",
        parsing_status="PENDING",
    )

    job_svc = MagicMock()
    job_svc.get_job = AsyncMock(return_value=job_obj)
    job_svc.update_job = AsyncMock()

    resume_svc = MagicMock()
    resume_svc.get_resume = AsyncMock(return_value=resume_obj)
    resume_svc.update_resume_status = AsyncMock()

    candidate_svc = MagicMock()
    candidate_svc.update_candidate_from_parsing = AsyncMock()

    embedding_svc = MagicMock()
    embedding_svc.generate_candidate_embedding = AsyncMock()

    class FakeStorageService:
        async def get_file(self, _file_url: str) -> DummyFile:
            return DummyFile()

    class FakePdfParser:
        def parse(self, _file_obj: object) -> str:
            return "Resume raw text with Python and Master of Science"

    class FakeContactExtractor:
        def extract(self, _text: str) -> dict[str, object]:
            return {"email": "alice@example.com", "phone": "555-0100", "linkedin": None}

    class FakeSkillExtractor:
        def extract(self, _text: str) -> list[str]:
            return ["Python"]

        def extract_with_categories(self, _text: str) -> list[dict[str, str]]:
            return [{"skill": "Python", "category": "programming_language"}]

    class FakeProfileExtractor:
        def extract(self, _text: str) -> dict[str, object]:
            return {
                "experience_years": 4.5,
                "education": "Master of Science",
                "projects": ["AI Recruitment Engine"],
                "certifications": ["AWS Certified Developer"],
            }

    fake_db = AsyncMock()

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return fake_db

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.async_job_service.AsyncJobService", lambda: job_svc)
    monkeypatch.setattr("app.services.resume_service.ResumeService", lambda: resume_svc)
    monkeypatch.setattr("app.services.candidate_service.CandidateService", lambda: candidate_svc)
    monkeypatch.setattr("app.services.embedding_service.EmbeddingService", lambda: embedding_svc)
    monkeypatch.setattr("app.services.storage_service.get_storage_service", lambda: FakeStorageService())
    monkeypatch.setattr("ai_engine.parsers.pdf_parser.PdfParser", FakePdfParser)
    monkeypatch.setattr("ai_engine.extractors.contact_extractor.ContactExtractor", FakeContactExtractor)
    monkeypatch.setattr("ai_engine.extractors.skill_extractor.SkillExtractor", FakeSkillExtractor)
    monkeypatch.setattr("ai_engine.extractors.profile_extractor.ProfileExtractor", FakeProfileExtractor)
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    result = await tasks_module.parse_resume_task(async_job_id, str(resume_id))
    assert result == {"status": "completed"}

    candidate_svc.update_candidate_from_parsing.assert_awaited_once_with(
        fake_db,
        candidate_id=cand_id,
        contacts={"email": "alice@example.com", "phone": "555-0100", "linkedin": None},
        skills=["Python"],
        experience_years=4.5,
        education="Master of Science",
        skill_categories={"Python": "programming_language"},
    )
    embedding_svc.generate_candidate_embedding.assert_awaited_once_with(
        fake_db,
        cand_id,
        "Resume raw text with Python and Master of Science",
        regenerate=True,
    )
    final_call = job_svc.update_job.call_args_list[-1]
    assert final_call.kwargs["status"] == "COMPLETED"
    assert final_call.kwargs["result_json"]["profile"] == {
        "projects": ["AI Recruitment Engine"],
        "certifications": ["AWS Certified Developer"],
        "experience_years": 4.5,
        "education": "Master of Science",
    }


@pytest.mark.asyncio
async def test_parse_resume_task_embedding_failure_is_non_fatal_mocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from app.tasks import tasks as tasks_module

    cand_id = uuid4()
    resume_id = uuid4()
    async_job_id = str(uuid4())

    job_svc = MagicMock()
    job_svc.get_job = AsyncMock(return_value=SimpleNamespace(id=async_job_id, status="PENDING", attempts=0))
    job_svc.update_job = AsyncMock()

    resume_svc = MagicMock()
    resume_svc.get_resume = AsyncMock(
        return_value=SimpleNamespace(
            id=resume_id,
            candidate_id=cand_id,
            file_name="resume.pdf",
            file_url="resume.pdf",
            file_type="application/pdf",
            parsing_status="PENDING",
        )
    )
    resume_svc.update_resume_status = AsyncMock()

    candidate_svc = MagicMock()
    candidate_svc.update_candidate_from_parsing = AsyncMock()

    embedding_svc = MagicMock()
    embedding_svc.generate_candidate_embedding = AsyncMock(side_effect=RuntimeError("embedding fail"))

    class FakeStorageService:
        async def get_file(self, _file_url: str) -> DummyFile:
            return DummyFile()

    class FakePdfParser:
        def parse(self, _file_obj: object) -> str:
            return "Resume content"

    class FakeContactExtractor:
        def extract(self, _text: str) -> dict[str, object]:
            return {}

    class FakeSkillExtractor:
        def extract_with_categories(self, _text: str) -> list[dict[str, str]]:
            return []

    class FakeProfileExtractor:
        def extract(self, _text: str) -> dict[str, object]:
            return {"experience_years": None, "education": None, "projects": [], "certifications": []}

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return AsyncMock()

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.async_job_service.AsyncJobService", lambda: job_svc)
    monkeypatch.setattr("app.services.resume_service.ResumeService", lambda: resume_svc)
    monkeypatch.setattr("app.services.candidate_service.CandidateService", lambda: candidate_svc)
    monkeypatch.setattr("app.services.embedding_service.EmbeddingService", lambda: embedding_svc)
    monkeypatch.setattr("app.services.storage_service.get_storage_service", lambda: FakeStorageService())
    monkeypatch.setattr("ai_engine.parsers.pdf_parser.PdfParser", FakePdfParser)
    monkeypatch.setattr("ai_engine.extractors.contact_extractor.ContactExtractor", FakeContactExtractor)
    monkeypatch.setattr("ai_engine.extractors.skill_extractor.SkillExtractor", FakeSkillExtractor)
    monkeypatch.setattr("ai_engine.extractors.profile_extractor.ProfileExtractor", FakeProfileExtractor)
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    result = await tasks_module.parse_resume_task(async_job_id, str(resume_id))
    assert result == {"status": "completed"}
    resume_svc.update_resume_status.assert_awaited_once_with(
        resume_svc.update_resume_status.call_args.args[0],
        resume_id,
        status="COMPLETED",
    )


@pytest.mark.asyncio
async def test_parse_resume_task_retries_on_transient_error_mocked(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace
    from unittest.mock import AsyncMock, MagicMock
    from celery.exceptions import Retry
    from app.tasks import tasks as tasks_module

    resume_id = uuid4()
    async_job_id = str(uuid4())
    job_obj = SimpleNamespace(id=async_job_id, status="PENDING", attempts=0)

    job_svc = MagicMock()
    job_svc.get_job = AsyncMock(return_value=job_obj)
    job_svc.update_job = AsyncMock()

    resume_svc = MagicMock()
    resume_svc.get_resume = AsyncMock(
        return_value=SimpleNamespace(
            id=resume_id,
            candidate_id=uuid4(),
            file_name="resume.pdf",
            file_url="resume.pdf",
            file_type="application/pdf",
            parsing_status="PENDING",
        )
    )
    resume_svc.update_resume_status = AsyncMock()

    class FailingStorageService:
        async def get_file(self, _file_url: str) -> object:
            raise ConnectionError("S3 transient timeout")

    class DummyContext:
        async def __aenter__(self) -> AsyncMock:
            return AsyncMock()

        async def __aexit__(self, _exc_type: object, _exc: object, _tb: object) -> bool:
            return False

    class DummyLoop:
        def run_until_complete(self, coro: object) -> object:
            return coro

    retry_mock = MagicMock(side_effect=Retry("scheduled retry"))
    monkeypatch.setattr(tasks_module.parse_resume_task, "retry", retry_mock)
    monkeypatch.setattr("app.db.database.get_db_context", lambda: DummyContext())
    monkeypatch.setattr("app.services.async_job_service.AsyncJobService", lambda: job_svc)
    monkeypatch.setattr("app.services.resume_service.ResumeService", lambda: resume_svc)
    monkeypatch.setattr("app.services.storage_service.get_storage_service", lambda: FailingStorageService())
    monkeypatch.setattr("asyncio.get_event_loop", lambda: DummyLoop())

    with pytest.raises(Retry):
        await tasks_module.parse_resume_task(async_job_id, str(resume_id))

    assert job_obj.attempts == 1
    assert job_svc.update_job.call_args_list[-1].kwargs["status"] == "RETRYING"
    retry_mock.assert_called_once()
    assert retry_mock.call_args.kwargs["countdown"] == 30
