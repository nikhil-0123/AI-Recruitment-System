import json
from pathlib import Path
from unittest.mock import mock_open, patch

import pytest

from ai_engine.exceptions import ExtractorError
from ai_engine.extractors import ContactExtractor, SkillExtractor


def test_contact_extractor():
    text = """
    John Doe
    Software Engineer
    Email: john.doe@example.com
    Phone: +1 (555) 123-4567
    LinkedIn: linkedin.com/in/johndoe123
    """
    extractor = ContactExtractor()
    result = extractor.extract(text)

    assert result["name"] == "John Doe"
    assert result["email"] == "john.doe@example.com"
    assert result["phone"] == "+1 (555) 123-4567"
    assert result["linkedin"] == "linkedin.com/in/johndoe123"


def test_contact_extractor_missing_fields():
    text = """
    Jane Smith
    No contact info here.
    """
    extractor = ContactExtractor()
    result = extractor.extract(text)

    assert result["name"] == "Jane Smith"
    assert result["email"] is None
    assert result["phone"] is None
    assert result["linkedin"] is None


def test_skill_extractor():
    text = """
    I am proficient in Python, Java, and React.
    I also have some experience with Docker and AWS.
    I do not know c++ or c#.
    """
    extractor = SkillExtractor()
    skills = extractor.extract(text)

    expected_skills = ["AWS", "Docker", "Java", "Python", "React"]
    # Check that all expected skills are found
    for skill in expected_skills:
        assert skill in skills
    assert "C++" in skills
    assert "C#" in skills


def test_skills_master_has_at_least_90_unique_categorized_skills():
    master_path = Path(__file__).resolve().parents[1] / "extractors" / "skills_master.json"
    with open(master_path, "r", encoding="utf-8") as f:
        data = json.load(f)

    assert isinstance(data, dict)
    assert len(data) >= 6

    all_skills: list[str] = []
    for category, items in data.items():
        assert isinstance(category, str) and category.strip()
        assert isinstance(items, list) and len(items) > 0
        all_skills.extend(items)

    assert len(all_skills) >= 90
    assert len({s.lower() for s in all_skills}) == len(all_skills)


def test_skill_extractor_categories_and_punctuation_lookarounds():
    text = "Built services with .NET, FastAPI, PostgreSQL, PyTorch, and GitHub Actions."
    extractor = SkillExtractor()

    skills = extractor.extract(text)
    assert skills == [".NET", "FastAPI", "GitHub Actions", "PostgreSQL", "PyTorch"]

    categorized = extractor.extract_with_categories(text)
    assert categorized == [
        {"skill": ".NET", "category": "Backend"},
        {"skill": "FastAPI", "category": "Backend"},
        {"skill": "GitHub Actions", "category": "Cloud & DevOps"},
        {"skill": "PostgreSQL", "category": "Database"},
        {"skill": "PyTorch", "category": "AI/ML & Data"},
    ]

    assert extractor.get_skill_category("python") == "Programming"
    assert extractor.get_skill_category("React") == "Frontend"
    assert extractor.get_skill_category("Pytest") == "Testing & Tools"
    assert extractor.get_skill_category("UnknownToolXYZ") == "extracted"


def test_skill_extractor_word_boundaries():
    extractor = SkillExtractor()
    # "JavaScript" must not trigger "Java"; "foo.net" must not trigger ".NET"
    skills = extractor.extract("Frontend engineer using JavaScript and foo.net hosting.")
    assert "JavaScript" in skills
    assert "Java" not in skills
    assert ".NET" not in skills


def test_skill_extractor_flat_list_backward_compatibility():
    flat_payload = json.dumps(["Python", "Docker", "C++"])
    with patch("builtins.open", mock_open(read_data=flat_payload)):
        extractor = SkillExtractor(master_skills_path="custom_flat_skills.json")

    assert extractor.extract("Using python and C++") == ["C++", "Python"]
    assert extractor.get_skill_category("Python") == "extracted"
    assert extractor.extract_with_categories("Docker & Python") == [
        {"skill": "Docker", "category": "extracted"},
        {"skill": "Python", "category": "extracted"},
    ]


def test_skill_extractor_empty_and_invalid_inputs():
    extractor = SkillExtractor()
    assert extractor.extract("") == []
    assert extractor.extract_with_categories("") == []

    missing_path = str(Path(__file__).resolve().parent / "nonexistent_skills.json")
    with pytest.raises(ExtractorError):
        SkillExtractor(master_skills_path=missing_path)

    with patch("builtins.open", mock_open(read_data='"not-a-dict-or-list"')):
        with pytest.raises(ExtractorError):
            SkillExtractor(master_skills_path="invalid.json")
