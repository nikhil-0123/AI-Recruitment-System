from __future__ import annotations

import math
import uuid
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.config import settings
from app.models.ai_summary import AISummary
from app.models.candidate import Candidate
from app.models.candidate_embedding import CandidateEmbedding
from app.models.job import Job
from app.models.job_embedding import JobEmbedding
from app.services.embedding_service import EmbeddingService
from app.services.matching_service import MatchingService
from app.services.ranking_service import RankingService


@pytest.mark.asyncio
async def test_embedding_service_stub_backend_is_deterministic_and_normalized(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "EMBEDDING_BACKEND", "stub")
    service = EmbeddingService()

    vec1 = await service._generate_embedding("Senior Python FastAPI PostgreSQL Developer")
    vec2 = await service._generate_embedding("Senior Python FastAPI PostgreSQL Developer")
    vec_similar = await service._generate_embedding("Python FastAPI Backend Engineer")
    vec_unrelated = await service._generate_embedding("Pastry Chef Bakery Croissant")
    vec_empty = await service._generate_embedding("   ")

    assert len(vec1) == 384
    assert vec1 == vec2
    assert math.isclose(sum(v * v for v in vec1), 1.0, rel_tol=1e-6)
    assert all(v == 0.0 for v in vec_empty)

    matching = MatchingService()
    sim_score = await matching.compute_semantic_score(vec1, vec_similar)
    unrelated_score = await matching.compute_semantic_score(vec1, vec_unrelated)
    assert sim_score > unrelated_score


@pytest.mark.asyncio
async def test_embedding_service_sentence_transformers_backend(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "EMBEDDING_BACKEND", "sentence_transformers")
    monkeypatch.setattr(settings, "EMBEDDING_MODEL", "all-MiniLM-L6-v2")

    captured: dict[str, str] = {}

    class FakeAIEmbeddingService:
        def __init__(self, model_name: str = "all-MiniLM-L6-v2") -> None:
            captured["model_name"] = model_name

        def embed_text(self, text: str) -> list[float]:
            captured["text"] = text
            return [0.5] * 384

    monkeypatch.setattr(
        "ai_engine.embeddings.embedding_service.EmbeddingService",
        FakeAIEmbeddingService,
    )

    service = EmbeddingService()
    result = await service._generate_embedding("FastAPI engineer")

    assert captured == {"model_name": "all-MiniLM-L6-v2", "text": "FastAPI engineer"}
    assert len(result) == 384
    assert result[0] == 0.5


@pytest.mark.asyncio
async def test_embedding_service_generate_candidate_and_job_respects_regenerate(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(settings, "EMBEDDING_BACKEND", "stub")

    cand_id = uuid.uuid4()
    job_id = uuid.uuid4()
    existing_cand_emb = CandidateEmbedding(
        candidate_id=cand_id,
        embedding=[0.1] * 384,
        model_name="all-MiniLM-L6-v2",
        model_version="1.0",
    )
    existing_job_emb = JobEmbedding(
        job_id=job_id,
        embedding=[0.2] * 384,
        model_name="all-MiniLM-L6-v2",
        model_version="1.0",
    )

    repo = MagicMock()
    repo.get_candidate_embedding = AsyncMock(return_value=existing_cand_emb)
    repo.upsert_candidate_embedding = AsyncMock(return_value=existing_cand_emb)
    repo.get_job_embedding = AsyncMock(return_value=existing_job_emb)
    repo.upsert_job_embedding = AsyncMock(return_value=existing_job_emb)

    db = AsyncMock()
    db.get = AsyncMock(
        side_effect=lambda model, ident: Candidate(id=cand_id, full_name="Alice")
        if model is Candidate
        else Job(id=job_id, recruiter_id=uuid.uuid4(), title="Eng", description="Desc")
    )

    service = EmbeddingService(repository=repo)

    # regenerate=False returns cached embedding without upsert
    res_cached = await service.generate_candidate_embedding(db, cand_id, "Python", regenerate=False)
    assert res_cached is existing_cand_emb
    repo.upsert_candidate_embedding.assert_not_awaited()

    # regenerate=True computes new vector and upserts
    await service.generate_candidate_embedding(db, cand_id, "Python", regenerate=True)
    repo.upsert_candidate_embedding.assert_awaited_once()

    res_job_cached = await service.generate_job_embedding(db, job_id, "Eng\nDesc", regenerate=False)
    assert res_job_cached is existing_job_emb
    repo.upsert_job_embedding.assert_not_awaited()

    await service.generate_job_embedding(db, job_id, "Eng\nDesc", regenerate=True)
    repo.upsert_job_embedding.assert_awaited_once()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("cand_edu", "req_edu", "expected"),
    [
        ("PhD in Computer Science", "Bachelor of Science", 100.0),
        ("Master of Science", "MS", 100.0),
        ("MBA", "Master", 100.0),
        ("B.Tech in CSE", "Bachelor", 100.0),
        ("Diploma in IT", "Associate", 100.0),
        ("Bachelor of Science", "Master of Science", 60.0),
        ("MS", "PhD", 60.0),
        ("Associate Degree", "BS", 60.0),
        ("Associate", "Master", 0.0),
        ("Bachelor", "Doctorate", 0.0),
        ("Cloud Architecture Bootcamp Certificate", "Bootcamp", 100.0),
        ("High School", "PhD", 0.0),
        (None, "Bachelor", 0.0),
        ("Bachelor", None, 0.0),
    ],
)
async def test_matching_service_compute_education_score(
    cand_edu: str | None,
    req_edu: str | None,
    expected: float,
) -> None:
    cand_id = uuid.uuid4()
    job_id = uuid.uuid4()
    candidate = Candidate(id=cand_id, full_name="Alice", education=cand_edu)
    job = Job(
        id=job_id,
        recruiter_id=uuid.uuid4(),
        title="Backend",
        description="APIs",
        education_required=req_edu,
    )
    db = AsyncMock()
    db.get = AsyncMock(side_effect=lambda model, _: candidate if model is Candidate else job)

    score = await MatchingService().compute_education_score(db, cand_id, job_id)
    assert score == expected


@pytest.mark.asyncio
async def test_ranking_service_populates_skill_gap_and_composite_ai_score_without_summary() -> None:
    cand_id = uuid.uuid4()
    job_id = uuid.uuid4()

    embedding_service = MagicMock()
    embedding_service.get_candidate_embedding = AsyncMock(
        return_value=SimpleNamespace(embedding=[1.0, 0.0])
    )
    embedding_service.get_job_embedding = AsyncMock(
        return_value=SimpleNamespace(embedding=[1.0, 0.0])
    )

    matching_service = MagicMock()
    matching_service.compute_semantic_score = AsyncMock(return_value=80.0)
    matching_service.compute_skill_score = AsyncMock(return_value=50.0)
    matching_service.compute_experience_score = AsyncMock(return_value=90.0)
    matching_service.compute_education_score = AsyncMock(return_value=100.0)

    cand_skills_result = MagicMock()
    cand_skills_result.scalars.return_value.all.return_value = ["Python", "Docker"]
    job_skills_result = MagicMock()
    job_skills_result.scalars.return_value.all.return_value = ["Python", "Kubernetes"]

    db = AsyncMock()
    db.execute = AsyncMock(side_effect=[cand_skills_result, job_skills_result])

    repo = MagicMock()
    repo.upsert = AsyncMock(side_effect=lambda _db, **kwargs: SimpleNamespace(**kwargs))

    ai_summary_repo = MagicMock()
    ai_summary_repo.get_by_candidate_and_job = AsyncMock(return_value=None)

    service = RankingService(
        embedding_service=embedding_service,
        matching_service=matching_service,
        repository=repo,
        ai_summary_repository=ai_summary_repo,
    )

    score = await service.calculate_candidate_score(db, cand_id, job_id)

    expected_ai = round(50.0 * 0.6 + 80.0 * 0.4, 2)  # 62.0
    expected_final = round(
        80.0 * 0.35 + 50.0 * 0.25 + 90.0 * 0.20 + 100.0 * 0.10 + expected_ai * 0.10,
        2,
    )

    assert score.ai_score == expected_ai
    assert score.final_score == expected_final
    assert score.matched_skills == ["Python"]
    assert score.missing_skills == ["Kubernetes"]
    assert score.recommendation == "Recommended"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("recommendation", "expected_ai_score"),
    [
        ("Highly Recommended", 95.0),
        ("Recommended", 80.0),
        ("Consider", 60.0),
        ("Rejected", 25.0),
    ],
)
async def test_ranking_service_maps_ai_summary_recommendation(
    recommendation: str,
    expected_ai_score: float,
) -> None:
    cand_id = uuid.uuid4()
    job_id = uuid.uuid4()

    embedding_service = MagicMock()
    embedding_service.get_candidate_embedding = AsyncMock(return_value=None)
    embedding_service.get_job_embedding = AsyncMock(return_value=None)

    matching_service = MagicMock()
    matching_service.compute_semantic_score = AsyncMock(return_value=70.0)
    matching_service.compute_skill_score = AsyncMock(return_value=60.0)
    matching_service.compute_experience_score = AsyncMock(return_value=80.0)
    matching_service.compute_education_score = AsyncMock(return_value=100.0)

    empty_result = MagicMock()
    empty_result.scalars.return_value.all.return_value = []
    db = AsyncMock()
    db.execute = AsyncMock(return_value=empty_result)

    repo = MagicMock()
    repo.upsert = AsyncMock(side_effect=lambda _db, **kwargs: SimpleNamespace(**kwargs))

    ai_summary_repo = MagicMock()
    ai_summary_repo.get_by_candidate_and_job = AsyncMock(
        return_value=AISummary(
            candidate_id=cand_id,
            job_id=job_id,
            strengths=["Strong Python"],
            weaknesses=[],
            recommendation=recommendation,
            summary_text="Summary",
            is_fallback=False,
        )
    )

    service = RankingService(
        embedding_service=embedding_service,
        matching_service=matching_service,
        repository=repo,
        ai_summary_repository=ai_summary_repo,
    )

    score = await service.calculate_candidate_score(db, cand_id, job_id)
    assert score.ai_score == expected_ai_score
    expected_final = round(
        70.0 * 0.35 + 60.0 * 0.25 + 80.0 * 0.20 + 100.0 * 0.10 + expected_ai_score * 0.10,
        2,
    )
    assert score.final_score == expected_final
    assert Decimal(str(score.final_score)) >= Decimal("0")
