from datetime import date

from ai_engine.extractors import ProfileExtractor


def test_profile_extractor_full_resume():
    text = """
    Jane Doe
    Senior Software Engineer

    Summary:
    Backend engineer with 6+ years of experience building distributed systems.

    Experience
    Senior Engineer, Acme Corp (Jan 2021 - Jan 2024)
    Software Engineer, Beta Inc (2018 - 2020)

    Education
    Master of Science in Computer Science, Stanford University (2016 - 2018)
    Bachelor of Technology in Computer Engineering (2012 - 2016)

    Projects
    - Distributed Job Queue: Built with FastAPI, Celery, and Redis
    - Resume AI Screener: Semantic matching pipeline using PyTorch

    Certifications
    - AWS Certified Solutions Architect - Associate
    - Certified Kubernetes Administrator (CKA)
    """
    extractor = ProfileExtractor()
    result = extractor.extract(text)

    assert result["experience_years"] == 6.0
    assert result["education"] == "Master of Science"
    assert result["projects"] == [
        "Distributed Job Queue: Built with FastAPI, Celery, and Redis",
        "Resume AI Screener: Semantic matching pipeline using PyTorch",
    ]
    assert result["certifications"] == [
        "AWS Certified Solutions Architect - Associate",
        "Certified Kubernetes Administrator (CKA)",
    ]


def test_profile_extractor_explicit_experience_patterns():
    extractor = ProfileExtractor()
    assert extractor.extract("Experienced developer with 5+ years in backend.")["experience_years"] == 5.0
    assert extractor.extract("Total Experience: 3.5 yrs")["experience_years"] == 3.5


def test_profile_extractor_date_ranges_and_present():
    extractor = ProfileExtractor()

    res_fixed = extractor.extract("Experience\nEngineer 2020 - 2024")
    assert res_fixed["experience_years"] == 4.0

    # Overlapping periods (2019-2022 and 2020-2023) should merge to 2019-2023 = 4.0 years
    res_overlap = extractor.extract(
        "Experience\nRole A (2019 - 2022)\nRole B (2020 - 2023)"
    )
    assert res_overlap["experience_years"] == 4.0

    # Present date range should compute safely relative to today
    today = date.today()
    expected_months = (today.year * 12 + (today.month - 1)) - (2021 * 12 + 0)
    expected_years = round(expected_months / 12.0, 1)
    res_present = extractor.extract("Experience\nLead Dev, Jan 2021 - Present")
    assert res_present["experience_years"] == expected_years


def test_profile_extractor_ignores_education_dates_for_experience():
    text = """
    Education
    Bachelor of Science in Computer Science (2016 - 2020, 4 years)
    """
    extractor = ProfileExtractor()
    result = extractor.extract(text)
    assert result["experience_years"] is None
    assert result["education"] == "Bachelor of Science"


def test_profile_extractor_malformed_dates_never_crash():
    text = """
    Experience
    Role A (2024 - 2020)
    Role B (9999 - 10000)
    Role C (Feb 31, 2020 - ???)
    Role D (2095 - 2099)
    """
    extractor = ProfileExtractor()
    result = extractor.extract(text)
    assert result["experience_years"] is None
    assert result["projects"] == []
    assert result["certifications"] == []


def test_profile_extractor_education_tiers_and_false_positive_guard():
    extractor = ProfileExtractor()

    assert extractor.extract("Education: Ph.D. in Machine Learning, B.S. in Math")["education"] == "PhD"
    assert extractor.extract("Education: B.Tech in Information Technology")["education"] == "Bachelor of Technology"
    assert extractor.extract("Holding a Master's degree in Physics")["education"] == "Master"
    assert extractor.extract("Bachelor's degree in Software Engineering")["education"] == "Bachelor"
    assert extractor.extract("Associate of Science in IT")["education"] == "Associate"

    # MS Office in skills must not be misclassified as Master of Science
    assert extractor.extract("Skills: Python, MS Office, MS Word, MS SQL")["education"] is None


def test_profile_extractor_projects_and_inline_certifications():
    text = """
    KEY PROJECTS
    1. Cloud Cost Optimizer - Reduced AWS spend by 30%
    2. Real-time Fraud Detector

    Skills: Python, Docker, PMP, CKA, AZ-104
    """
    extractor = ProfileExtractor()
    result = extractor.extract(text)

    assert result["projects"] == [
        "Cloud Cost Optimizer - Reduced AWS spend by 30%",
        "Real-time Fraud Detector",
    ]
    assert "PMP" in result["certifications"]
    assert "CKA" in result["certifications"]
    assert "AZ-104" in result["certifications"]


def test_profile_extractor_empty_and_messy_inputs():
    extractor = ProfileExtractor()
    expected_empty = {
        "experience_years": None,
        "education": None,
        "projects": [],
        "certifications": [],
    }

    assert extractor.extract("") == expected_empty
    assert extractor.extract("   \n\t  ") == expected_empty
    assert extractor.extract(None) == expected_empty  # type: ignore[arg-type]
    assert extractor.extract("@@@ ### $$$ --- === \x00 \ufffd") == expected_empty
