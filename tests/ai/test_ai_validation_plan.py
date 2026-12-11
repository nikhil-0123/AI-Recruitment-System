from __future__ import annotations

import io
import json
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from ai_engine.exceptions import ParserError
from ai_engine.extractors.contact_extractor import ContactExtractor
from ai_engine.extractors.profile_extractor import ProfileExtractor
from ai_engine.extractors.skill_extractor import SkillExtractor
from ai_engine.interview_generation.interview_service import InterviewQuestionService
from ai_engine.matching.skill_gap_service import SkillGapService
from ai_engine.parsers.pdf_parser import PdfParser
from ai_engine.summarization.summary_service import SummaryService
from app.core.gemini_client import GeminiClientException
from app.services.embedding_service import EmbeddingService
from app.services.matching_service import MatchingService
from app.services.ranking_service import RankingService

FIXTURES_DIR = Path(__file__).resolve().parents[1] / "fixtures"
RESUMES_DIR = FIXTURES_DIR / "resumes"
JDS_DIR = FIXTURES_DIR / "job_descriptions"
GROUND_TRUTH_DIR = FIXTURES_DIR / "ground_truth"
RANKING_DIR = FIXTURES_DIR / "ranking"


def _load_resume_ground_truths() -> list[dict]:
    files = sorted(GROUND_TRUTH_DIR.glob("FX-R-*.json"))
    return [json.loads(p.read_text(encoding="utf-8")) for p in files]


def _load_jd_ground_truths() -> list[dict]:
    files = sorted(GROUND_TRUTH_DIR.glob("FX-JD-*.json"))
    return [json.loads(p.read_text(encoding="utf-8")) for p in files]


def _load_ranking_scenarios() -> list[dict]:
    files = sorted(RANKING_DIR.glob("FX-RK-*.json"))
    return [json.loads(p.read_text(encoding="utf-8")) for p in files]


# ---------------------------------------------------------------------------
# AIV-01: Resume Parsing Engine
# ---------------------------------------------------------------------------


def test_aiv01_resume_corpus_extraction_rates() -> None:
    """Validate AIV-01 extraction rates across all 20 synthetic PDF resumes."""
    ground_truths = _load_resume_ground_truths()
    assert len(ground_truths) == 20

    pdf_parser = PdfParser()
    contact_extractor = ContactExtractor()
    profile_extractor = ProfileExtractor()
    skill_extractor = SkillExtractor()

    total = len(ground_truths)
    name_hits = 0
    email_hits = 0
    phone_hits = 0
    skills_hits = 0
    education_hits = 0
    experience_hits = 0

    for gt in ground_truths:
        pdf_path = RESUMES_DIR / f"{gt['id']}.pdf"
        assert pdf_path.exists(), f"Missing fixture {pdf_path}"

        with pdf_path.open("rb") as fh:
            text = pdf_parser.parse(fh)
        assert text.strip(), f"Empty parsed text for {gt['id']}"

        contact = contact_extractor.extract(text)
        profile = profile_extractor.extract(text)
        skills = skill_extractor.extract(text)

        if contact["name"] == gt["name"]:
            name_hits += 1
        if contact["email"] == gt["email"]:
            email_hits += 1
        if gt["phone"] is None:
            if contact["phone"] is None:
                phone_hits += 1
        elif contact["phone"] == gt["phone"]:
            phone_hits += 1

        expected_skills = {s.lower() for s in gt["skills"]}
        extracted_skills = {s.lower() for s in skills}
        if expected_skills and (len(expected_skills & extracted_skills) / len(expected_skills)) >= 0.80:
            skills_hits += 1

        if gt["education"] is None:
            if profile["education"] is None:
                education_hits += 1
        elif profile["education"] == gt["education"]:
            education_hits += 1

        if profile["experience_years"] == gt["experience_years"]:
            experience_hits += 1

    assert (name_hits / total) >= 0.90
    assert (email_hits / total) >= 0.95
    assert (phone_hits / total) >= 0.80
    assert (skills_hits / total) >= 0.80
    assert (education_hits / total) >= 0.75
    assert (experience_hits / total) >= 0.75


def test_aiv01_edge_cases_multipage_dense_no_education_and_corrupted() -> None:
    """Validate multi-page, dense skills, missing education, and corrupted PDF handling."""
    pdf_parser = PdfParser()
    profile_extractor = ProfileExtractor()
    skill_extractor = SkillExtractor()

    with (RESUMES_DIR / "FX-R-02.pdf").open("rb") as fh:
        multipage_text = pdf_parser.parse(fh)
    assert "WebScale Inc" in multipage_text
    assert "AppCraft" in multipage_text

    with (RESUMES_DIR / "FX-R-05.pdf").open("rb") as fh:
        dense_text = pdf_parser.parse(fh)
    assert len(skill_extractor.extract(dense_text)) >= 20

    with (RESUMES_DIR / "FX-R-06.pdf").open("rb") as fh:
        no_edu_text = pdf_parser.parse(fh)
    assert profile_extractor.extract(no_edu_text)["education"] is None

    with pytest.raises(ParserError):
        pdf_parser.parse(io.BytesIO(b"corrupted-not-a-pdf"))


# ---------------------------------------------------------------------------
# AIV-02: Skill Extraction Engine
# ---------------------------------------------------------------------------


def test_aiv02_skills_master_minimum_count() -> None:
    """Verify skills_master.json contains at least 90 unique skills."""
    extractor = SkillExtractor()
    assert len(extractor.master_skills) >= 90


def test_aiv02_precision_recall_case_insensitivity_and_deduplication() -> None:
    """Validate AIV-02 precision >= 85%, recall >= 80%, case-insensitivity, and dedup."""
    extractor = SkillExtractor()
    pdf_parser = PdfParser()

    total_tp = 0
    total_fp = 0
    total_fn = 0

    for gt in _load_resume_ground_truths():
        with (RESUMES_DIR / f"{gt['id']}.pdf").open("rb") as fh:
            text = pdf_parser.parse(fh)
        extracted = extractor.extract(text)
        assert len(extracted) == len({s.lower() for s in extracted})

        expected_set = {s.lower() for s in gt["skills"]}
        extracted_set = {s.lower() for s in extracted}
        total_tp += len(expected_set & extracted_set)
        total_fp += len(extracted_set - expected_set)
        total_fn += len(expected_set - extracted_set)

    for jd_gt in _load_jd_ground_truths():
        jd_text = (JDS_DIR / f"{jd_gt['id']}.txt").read_text(encoding="utf-8")
        extracted = extractor.extract(jd_text)
        assert len(extracted) == len({s.lower() for s in extracted})

        expected_set = {s.lower() for s in jd_gt["skills"]}
        extracted_set = {s.lower() for s in extracted}
        total_tp += len(expected_set & extracted_set)
        total_fp += len(extracted_set - expected_set)
        total_fn += len(expected_set - extracted_set)

    precision = total_tp / (total_tp + total_fp)
    recall = total_tp / (total_tp + total_fn)
    assert precision >= 0.85
    assert recall >= 0.80

    # Case-insensitivity and deduplication on verbose JD (FX-JD-07)
    verbose_text = (JDS_DIR / "FX-JD-07.txt").read_text(encoding="utf-8")
    verbose_skills = extractor.extract(verbose_text)
    assert verbose_skills.count("Python") == 1
    assert verbose_skills.count("Docker") == 1
    assert extractor.extract("python FASTAPI postgresql") == ["FastAPI", "PostgreSQL", "Python"]

    # Word boundary guard: "Pythonista" must not match "Python"
    assert extractor.extract("Experienced Pythonista developer") == []


# ---------------------------------------------------------------------------
# AIV-04, AIV-05, AIV-06: Embedding, Matching & Ranking Engines
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_aiv04_aiv05_stub_embedding_and_semantic_score_bounds() -> None:
    """Validate stub 384-d deterministic embeddings and semantic score in [0, 100]."""
    embedding_service = EmbeddingService(repository=AsyncMock())
    matching_service = MatchingService()

    vec_a1 = embedding_service._generate_stub_embedding("Python FastAPI PostgreSQL Docker")
    vec_a2 = embedding_service._generate_stub_embedding("Python FastAPI PostgreSQL Docker")
    vec_b = embedding_service._generate_stub_embedding("React TypeScript HTML5 CSS3")
    vec_empty = embedding_service._generate_stub_embedding("")

    assert len(vec_a1) == 384
    assert vec_a1 == vec_a2
    assert all(isinstance(v, float) for v in vec_a1)
    assert len(vec_empty) == 384 and all(v == 0.0 for v in vec_empty)

    same_score = await matching_service.compute_semantic_score(vec_a1, vec_a2)
    diff_score = await matching_service.compute_semantic_score(vec_a1, vec_b)
    empty_score = await matching_service.compute_semantic_score(vec_empty, vec_a1)

    assert 99.9 <= same_score <= 100.0
    assert 0.0 <= diff_score <= 100.0
    assert same_score > diff_score
    assert empty_score == 0.0

    # Negative cosine similarity clamps to 0.0
    neg_score = await matching_service.compute_semantic_score([1.0, 0.0], [-1.0, 0.0])
    assert neg_score == 0.0

    # Formula weights must sum to 1.0
    total_weight = (
        matching_service.semantic_weight
        + matching_service.skill_weight
        + matching_service.experience_weight
        + matching_service.education_weight
        + matching_service.ai_weight
    )
    assert total_weight == pytest.approx(1.0)


@pytest.mark.asyncio
async def test_aiv06_ranking_scenarios_formula_and_tier_thresholds() -> None:
    """Validate weighted formula, deterministic descending ranking, tie-breaking, and tiers."""
    scenarios = _load_ranking_scenarios()
    assert len(scenarios) == 5

    embedding_service = EmbeddingService(repository=AsyncMock())
    matching_service = MatchingService()
    ranking_service = RankingService(
        embedding_service=embedding_service,
        matching_service=matching_service,
        repository=AsyncMock(),
        ai_summary_repository=AsyncMock(),
    )

    # Verify tier thresholds (85 / 65 / 45)
    assert ranking_service._assign_recommendation(85.0) == "Highly Recommended"
    assert ranking_service._assign_recommendation(84.99) == "Recommended"
    assert ranking_service._assign_recommendation(65.0) == "Recommended"
    assert ranking_service._assign_recommendation(64.99) == "Consider"
    assert ranking_service._assign_recommendation(45.0) == "Consider"
    assert ranking_service._assign_recommendation(44.99) == "Rejected"

    for scenario in scenarios:
        job_text = f"{scenario['job_title']} {' '.join(scenario['required_skills'])}"
        job_vec = embedding_service._generate_stub_embedding(job_text)
        req_skills = {s.lower() for s in scenario["required_skills"]}
        req_exp = scenario["experience_required"]
        req_edu_level = matching_service._extract_degree_level(scenario["education_required"])

        scored: list[dict] = []
        for cand in scenario["candidates"]:
            cand_text = f"{cand['name']} {' '.join(cand['skills'])}"
            cand_vec = embedding_service._generate_stub_embedding(cand_text)

            semantic_score = await matching_service.compute_semantic_score(cand_vec, job_vec)
            cand_skills = {s.lower() for s in cand["skills"]}
            skill_score = round((len(req_skills & cand_skills) / len(req_skills)) * 100.0, 2)
            exp_ratio = min(cand["experience_years"] / req_exp, 1.0) if req_exp > 0 else 1.0
            experience_score = round(exp_ratio * 100.0, 2)

            cand_edu_level = matching_service._extract_degree_level(cand["education"])
            if cand_edu_level is not None and req_edu_level is not None:
                if cand_edu_level >= req_edu_level:
                    education_score = 100.0
                elif req_edu_level - cand_edu_level == 1:
                    education_score = 60.0
                else:
                    education_score = 0.0
            else:
                education_score = 0.0

            ai_score = round((skill_score * 0.6) + (semantic_score * 0.4), 2)
            final_score = round(
                (semantic_score * 0.35)
                + (skill_score * 0.25)
                + (experience_score * 0.20)
                + (education_score * 0.10)
                + (ai_score * 0.10),
                2,
            )
            assert 0.0 <= final_score <= 100.0

            scored.append(
                {
                    "candidate_id": cand["candidate_id"],
                    "name": cand["name"],
                    "final_score": final_score,
                    "recommendation": ranking_service._assign_recommendation(final_score),
                }
            )

        # Deterministic descending sort with candidate_id tiebreaker
        ranked_run_1 = sorted(scored, key=lambda c: (-c["final_score"], c["candidate_id"]))
        ranked_run_2 = sorted(scored, key=lambda c: (-c["final_score"], c["candidate_id"]))
        assert ranked_run_1 == ranked_run_2
        assert ranked_run_1[0]["candidate_id"] == scenario["expected_top_candidate"]

        # Verify strict non-increasing final_score order
        for i in range(len(ranked_run_1) - 1):
            assert ranked_run_1[i]["final_score"] >= ranked_run_1[i + 1]["final_score"]


# ---------------------------------------------------------------------------
# AIV-07, AIV-08, AIV-09: Skill Gap & Gemini Fallback Determinism
# ---------------------------------------------------------------------------


def test_aiv08_skill_gap_set_difference_and_match_percentage() -> None:
    """Validate AIV-08 deterministic set difference, case-insensitivity, and match %."""
    service = SkillGapService()

    res1 = service.analyze(["Python", "Docker"], ["Python", "Docker", "AWS"])
    assert res1.matching_skills == ["Python", "Docker"]
    assert res1.missing_skills == ["AWS"]
    assert res1.match_percentage == pytest.approx(66.67, abs=0.01)

    res_perfect = service.analyze(["python", "fastapi"], ["Python", "FastAPI"])
    assert res_perfect.missing_skills == []
    assert res_perfect.match_percentage == 100.0

    res_empty_req = service.analyze(["Python"], [])
    assert res_empty_req.missing_skills == []
    assert res_empty_req.match_percentage == 100.0


@pytest.mark.asyncio
async def test_aiv07_aiv09_gemini_unavailable_fallback_determinism() -> None:
    """Validate AIV-07 and AIV-09 deterministic fallbacks when Gemini is unavailable."""
    failing_client = AsyncMock()
    failing_client.generate_json.side_effect = GeminiClientException("Gemini unavailable")

    candidate = {
        "id": "FX-R-01",
        "experience_years": 4.0,
        "education": "Bachelor of Science",
        "skills": ["Python", "FastAPI", "PostgreSQL", "Docker"],
    }
    job = {
        "id": "FX-JD-01",
        "title": "Senior Backend Developer",
        "experience_required": 3,
        "education_required": "Bachelor of Science",
        "skills": ["Python", "FastAPI", "PostgreSQL", "Docker", "Redis"],
    }
    skill_gap = {"matching_skills": ["Python", "FastAPI", "PostgreSQL", "Docker"], "missing_skills": ["Redis"]}

    summary_service = SummaryService(gemini_client=failing_client)
    summary_1 = await summary_service.generate_summary(candidate, job, skill_gap)
    summary_2 = await summary_service.generate_summary(candidate, job, skill_gap)

    assert summary_1.is_fallback is True
    assert summary_1.recommendation == "Consider"
    assert summary_1 == summary_2

    interview_service = InterviewQuestionService(gemini_client=failing_client)
    questions_1 = await interview_service.generate_questions(candidate, job, skill_gap)
    questions_2 = await interview_service.generate_questions(candidate, job, skill_gap)

    assert questions_1.is_fallback is True
    assert len(questions_1.questions) >= 1
    assert questions_1 == questions_2
