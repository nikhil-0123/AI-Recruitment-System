from __future__ import annotations

from datetime import datetime, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.enums import UserRole
from app.core.security import create_access_token
from app.db.database import get_db
from app.main import app
from app.models.candidate import Candidate
from app.models.user import User
from app.repositories.candidate_repository import CandidateRepository
from app.repositories.pagination import PaginatedResult
from app.services.candidate_service import CandidateService


@pytest.mark.asyncio
async def test_create_and_list_candidates(async_session: AsyncSession) -> None:
    service = CandidateService(repository=CandidateRepository())

    candidate = await service.create_candidate(async_session, {
        "full_name": "Alice Smith",
        "email": "alice@example.com",
    })

    assert candidate.id is not None
    assert candidate.full_name == "Alice Smith"

    items, total = await service.list_candidates(async_session)
    assert total >= 1
    assert any(item.id == candidate.id for item in items)


@pytest.mark.asyncio
async def test_update_candidate_from_parsing_backward_compatible_mocked() -> None:
    cand_id = uuid4()
    candidate = Candidate(
        id=cand_id,
        full_name="Alice Smith",
        email=None,
        phone="555-0100",
        linkedin_url=None,
        experience_years=None,
        education=None,
    )
    mock_db = AsyncMock(spec=AsyncSession)
    mock_repo = AsyncMock(spec=CandidateRepository)
    mock_repo.get_by_id_or_raise.return_value = candidate

    async def _update(_db: AsyncSession, obj: Candidate, data: dict[str, object]) -> Candidate:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    mock_repo.update.side_effect = _update

    skill_repo = AsyncMock()
    skill_repo.get_or_create.side_effect = lambda _db, skill_name, category=None: SimpleNamespace(
        id=uuid4(), skill_name=skill_name, category=category
    )
    cs_repo = AsyncMock()
    cs_repo.get_by_candidate_and_skill.return_value = None

    service = CandidateService(repository=mock_repo)
    with (
        patch("app.repositories.skill_repository.SkillRepository", return_value=skill_repo),
        patch("app.repositories.candidate_skill_repository.CandidateSkillRepository", return_value=cs_repo),
    ):
        updated = await service.update_candidate_from_parsing(
            mock_db,
            cand_id,
            {"email": "alice@example.com", "phone": "999-9999", "linkedin": "https://linkedin.com/in/alice"},
            ["Python", "FastAPI"],
        )

    assert updated.email == "alice@example.com"
    assert updated.phone == "555-0100"  # not overwritten
    assert updated.linkedin_url == "https://linkedin.com/in/alice"
    assert updated.experience_years is None
    assert updated.education is None
    skill_repo.get_or_create.assert_any_await(mock_db, skill_name="Python", category="extracted")
    skill_repo.get_or_create.assert_any_await(mock_db, skill_name="FastAPI", category="extracted")
    assert cs_repo.create.await_count == 2


@pytest.mark.asyncio
async def test_update_candidate_from_parsing_extended_fields_mocked() -> None:
    cand_id = uuid4()
    candidate = Candidate(
        id=cand_id,
        full_name="Bob Builder",
        email="bob@example.com",
        phone=None,
        linkedin_url=None,
        experience_years=None,
        education=None,
    )
    mock_db = AsyncMock(spec=AsyncSession)
    mock_repo = AsyncMock(spec=CandidateRepository)
    mock_repo.get_by_id_or_raise.return_value = candidate

    async def _update(_db: AsyncSession, obj: Candidate, data: dict[str, object]) -> Candidate:
        for k, v in data.items():
            setattr(obj, k, v)
        return obj

    mock_repo.update.side_effect = _update

    skill_repo = AsyncMock()
    skill_repo.get_or_create.side_effect = lambda _db, skill_name, category=None: SimpleNamespace(
        id=uuid4(), skill_name=skill_name, category=category
    )
    cs_repo = AsyncMock()
    cs_repo.get_by_candidate_and_skill.return_value = None

    service = CandidateService(repository=mock_repo)
    with (
        patch("app.repositories.skill_repository.SkillRepository", return_value=skill_repo),
        patch("app.repositories.candidate_skill_repository.CandidateSkillRepository", return_value=cs_repo),
    ):
        updated = await service.update_candidate_from_parsing(
            mock_db,
            cand_id,
            {},
            ["Python", "Docker", "SQL"],
            experience_years=4.5,
            education="M.S. Computer Science",
            skill_categories={"Python": "programming", "Docker": "devops"},
        )

    assert updated.experience_years == Decimal("4.5")
    assert updated.education == "M.S. Computer Science"
    skill_repo.get_or_create.assert_any_await(mock_db, skill_name="Python", category="programming")
    skill_repo.get_or_create.assert_any_await(mock_db, skill_name="Docker", category="devops")
    skill_repo.get_or_create.assert_any_await(mock_db, skill_name="SQL", category="extracted")

    # Second call should NOT overwrite already-populated experience_years or education
    with (
        patch("app.repositories.skill_repository.SkillRepository", return_value=skill_repo),
        patch("app.repositories.candidate_skill_repository.CandidateSkillRepository", return_value=cs_repo),
    ):
        updated_again = await service.update_candidate_from_parsing(
            mock_db,
            cand_id,
            {},
            [],
            experience_years=10.0,
            education="PhD",
        )
    assert updated_again.experience_years == Decimal("4.5")
    assert updated_again.education == "M.S. Computer Science"


@pytest.mark.asyncio
async def test_search_candidates_repository_and_service_mocked() -> None:
    now = datetime.now(timezone.utc)
    cand = Candidate(
        id=uuid4(),
        full_name="Alice Python",
        email="alice@example.com",
        experience_years=Decimal("5.0"),
        created_at=now,
        updated_at=now,
    )

    items_result = MagicMock()
    items_result.scalars.return_value.all.return_value = [cand]
    count_result = MagicMock()
    count_result.scalar_one.return_value = 1

    mock_db = AsyncMock(spec=AsyncSession)
    mock_db.execute = AsyncMock(side_effect=[items_result, count_result])

    repo = CandidateRepository()
    service = CandidateService(repository=repo)
    items, total = await service.search_candidates(
        mock_db,
        skill="Python",
        min_experience=3.0,
        q="alice",
        page=1,
        page_size=10,
    )

    assert total == 1
    assert len(items) == 1
    assert items[0].full_name == "Alice Python"
    assert mock_db.execute.await_count == 2
    executed_sql = str(mock_db.execute.call_args_list[0].args[0])
    assert "candidate_skills" in executed_sql
    assert "experience_years" in executed_sql
    assert "full_name" in executed_sql and "email" in executed_sql


@pytest.mark.asyncio
async def test_get_candidate_detail_mocked() -> None:
    now = datetime.now(timezone.utc)
    cand_id = uuid4()
    job_id = uuid4()
    resume_id = uuid4()
    score_id = uuid4()

    candidate = Candidate(
        id=cand_id,
        full_name="Alice Detail",
        email="alice@example.com",
        experience_years=Decimal("4.0"),
        education="BS CS",
        created_at=now,
        updated_at=now,
    )
    resume = SimpleNamespace(
        id=resume_id,
        file_name="alice.pdf",
        file_url="uploads/alice.pdf",
        file_type="application/pdf",
        file_size=1234,
        parsing_status="COMPLETED",
        uploaded_at=now,
    )
    score = SimpleNamespace(
        id=score_id,
        job_id=job_id,
        skill_score=Decimal("85.00"),
        experience_score=Decimal("80.00"),
        education_score=Decimal("90.00"),
        semantic_score=Decimal("88.00"),
        ai_score=Decimal("75.00"),
        final_score=Decimal("84.70"),
        rank_position=1,
        matched_skills=["Python"],
        missing_skills=["Kubernetes"],
        recommendation="Recommended",
        created_at=now,
    )

    mock_repo = AsyncMock(spec=CandidateRepository)
    mock_repo.get_by_id_or_raise.return_value = candidate
    mock_repo.list_skill_names.return_value = ["FastAPI", "Python"]
    mock_repo.list_resumes.return_value = [resume]
    mock_repo.list_scores_with_job_title.return_value = [(score, "Backend Engineer")]

    mock_db = AsyncMock(spec=AsyncSession)
    service = CandidateService(repository=mock_repo)
    detail = await service.get_candidate_detail(mock_db, cand_id)

    assert detail["candidate"].id == cand_id
    assert detail["skills"] == ["FastAPI", "Python"]
    assert len(detail["resumes"]) == 1
    assert detail["resumes"][0].file_name == "alice.pdf"
    assert len(detail["scores"]) == 1
    assert detail["scores"][0]["job_title"] == "Backend Engineer"
    assert detail["scores"][0]["final_score"] == 84.7


@pytest.mark.asyncio
async def test_candidates_search_and_detail_routes_mocked() -> None:
    from app.api.deps import get_user_repository

    now = datetime.now(timezone.utc)
    hm_user = User(
        id=uuid4(),
        name="HM User",
        email="hm@example.com",
        password_hash="hashed",
        role=UserRole.HIRING_MANAGER.value,
        is_active=True,
    )
    cand_id = uuid4()
    job_id = uuid4()
    resume_id = uuid4()
    score_id = uuid4()

    fake_candidate = Candidate(
        id=cand_id,
        full_name="Alice Search",
        email="alice.search@example.com",
        experience_years=Decimal("6.0"),
        education="MS CS",
        created_at=now,
        updated_at=now,
    )
    fake_resume = SimpleNamespace(
        id=resume_id,
        file_name="alice.pdf",
        file_url="uploads/alice.pdf",
        file_type="application/pdf",
        file_size=512,
        parsing_status="COMPLETED",
        uploaded_at=now,
    )
    fake_score = {
        "id": score_id,
        "job_id": job_id,
        "job_title": "Senior Python Engineer",
        "skill_score": 90.0,
        "experience_score": 85.0,
        "education_score": 80.0,
        "semantic_score": 88.0,
        "ai_score": 82.0,
        "final_score": 86.8,
        "rank_position": 1,
        "matched_skills": ["Python"],
        "missing_skills": [],
        "recommendation": "Highly Recommended",
        "created_at": now,
    }

    mock_db = AsyncMock(spec=AsyncSession)
    mock_user_repo = AsyncMock()
    mock_user_repo.get_by_id_or_raise.return_value = hm_user

    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_user_repository] = lambda: mock_user_repo
    headers = {"Authorization": f"Bearer {create_access_token(subject=str(hm_user.id))}"}

    try:
        with (
            patch(
                "app.api.v1.candidates.CandidateService.search_candidates",
                new=AsyncMock(return_value=([fake_candidate], 1)),
            ) as mock_search,
            patch(
                "app.api.v1.candidates.CandidateService.get_candidate_detail",
                new=AsyncMock(
                    return_value={
                        "candidate": fake_candidate,
                        "skills": ["Python"],
                        "resumes": [fake_resume],
                        "scores": [fake_score],
                    }
                ),
            ),
        ):
            transport = ASGITransport(app=app)  # type: ignore[arg-type]
            async with AsyncClient(transport=transport, base_url="http://test") as client:
                search_res = await client.get(
                    "/api/v1/candidates/search?skill=Python&min_experience=5&q=alice&page=1&page_size=10",
                    headers=headers,
                )
                assert search_res.status_code == 200
                search_body = search_res.json()
                assert len(search_body) == 1
                assert search_body[0]["id"] == str(cand_id)
                assert search_body[0]["full_name"] == "Alice Search"
                mock_search.assert_awaited_once_with(
                    mock_db,
                    skill="Python",
                    min_experience=5.0,
                    q="alice",
                    page=1,
                    page_size=10,
                )

                detail_res = await client.get(f"/api/v1/candidates/{cand_id}", headers=headers)
                assert detail_res.status_code == 200
                detail_body = detail_res.json()
                assert detail_body["id"] == str(cand_id)
                assert detail_body["full_name"] == "Alice Search"
                assert detail_body["skills"] == ["Python"]
                assert len(detail_body["resumes"]) == 1
                assert detail_body["resumes"][0]["file_name"] == "alice.pdf"
                assert len(detail_body["scores"]) == 1
                assert detail_body["scores"][0]["job_title"] == "Senior Python Engineer"
    finally:
        app.dependency_overrides = {}

    assert PaginatedResult.create([fake_candidate], total=1, page=1, page_size=10).total == 1
