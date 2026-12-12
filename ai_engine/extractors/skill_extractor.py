from __future__ import annotations

import json
import os
import re

from ai_engine.exceptions import ExtractorError
from ai_engine.extractors.base_extractor import BaseExtractor

DEFAULT_SKILL_CATEGORY = "extracted"


class SkillExtractor(BaseExtractor):
    """
    Extracts technical skills and their categories from text based on a predefined dictionary.
    Supports both categorized mappings ({category: [skills]}) and legacy flat lists ([skills]).
    """

    def __init__(self, master_skills_path: str | None = None) -> None:
        if master_skills_path is None:
            # Default to the skills_master.json in the same directory
            master_skills_path = os.path.join(
                os.path.dirname(os.path.abspath(__file__)),
                "skills_master.json",
            )
        self.master_skills, self.skill_categories = self._load_skills(master_skills_path)
        self._skill_categories_lower: dict[str, str] = {
            skill.lower(): category for skill, category in self.skill_categories.items()
        }
        # Lookarounds handle names such as C++, C#, and .NET that contain punctuation.
        self._compiled_skills = {
            skill: re.compile(rf"(?<!\w){re.escape(skill)}(?!\w)", re.IGNORECASE)
            for skill in self.master_skills
        }

    def _load_skills(self, path: str) -> tuple[list[str], dict[str, str]]:
        try:
            with open(path, "r", encoding="utf-8") as f:
                raw_data = json.load(f)

            skills: list[str] = []
            categories: dict[str, str] = {}
            seen_lower: set[str] = set()

            if isinstance(raw_data, dict):
                for category, items in raw_data.items():
                    if not isinstance(category, str) or not isinstance(items, list):
                        raise ValueError(
                            f"Invalid category mapping for {category!r}: expected str -> list[str]"
                        )
                    clean_category = category.strip() or DEFAULT_SKILL_CATEGORY
                    for item in items:
                        if not isinstance(item, str):
                            raise ValueError(f"Skill entry must be str, got {type(item).__name__}")
                        clean_skill = item.strip()
                        if not clean_skill:
                            continue
                        key = clean_skill.lower()
                        if key not in seen_lower:
                            seen_lower.add(key)
                            skills.append(clean_skill)
                            categories[clean_skill] = clean_category
            elif isinstance(raw_data, list):
                for item in raw_data:
                    if not isinstance(item, str):
                        raise ValueError(f"Skill entry must be str, got {type(item).__name__}")
                    clean_skill = item.strip()
                    if not clean_skill:
                        continue
                    key = clean_skill.lower()
                    if key not in seen_lower:
                        seen_lower.add(key)
                        skills.append(clean_skill)
                        categories[clean_skill] = DEFAULT_SKILL_CATEGORY
            else:
                raise ValueError(
                    f"Unsupported skills_master format: expected dict or list, got {type(raw_data).__name__}"
                )

            return skills, categories
        except ExtractorError:
            raise
        except Exception as e:
            raise ExtractorError(f"Failed to load skills from {path}: {str(e)}") from e

    def get_skill_category(self, skill_name: str) -> str:
        """
        Return the category for a canonical or case-variant skill name,
        defaulting to "extracted" when unknown or uncategorized.
        """
        if not isinstance(skill_name, str):
            return DEFAULT_SKILL_CATEGORY
        return self._skill_categories_lower.get(skill_name.strip().lower(), DEFAULT_SKILL_CATEGORY)

    def extract(self, text: str) -> list[str]:
        """
        Extracts matched skills from the text.
        Returns a sorted deduplicated list of standard skill names.
        """
        try:
            if not isinstance(text, str):
                raise TypeError("text must be a str")
            if not text:
                return []
            extracted = set()
            for skill, pattern in self._compiled_skills.items():
                if pattern.search(text):
                    extracted.add(skill)
            return sorted(extracted)
        except Exception as e:
            raise ExtractorError(f"Skill extraction failed: {str(e)}") from e

    def extract_with_categories(self, text: str) -> list[dict[str, str]]:
        """
        Extracts matched skills paired with their categories.
        Returns a sorted list of {"skill": name, "category": cat} dicts.
        """
        skills = self.extract(text)
        return [
            {"skill": skill, "category": self.get_skill_category(skill)}
            for skill in skills
        ]
