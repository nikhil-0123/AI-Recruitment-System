from __future__ import annotations

from datetime import date
import re
from typing import Any

from ai_engine.extractors.base_extractor import BaseExtractor

_MONTH_MAP: dict[str, int] = {
    "jan": 1,
    "january": 1,
    "feb": 2,
    "february": 2,
    "mar": 3,
    "march": 3,
    "apr": 4,
    "april": 4,
    "may": 5,
    "jun": 6,
    "june": 6,
    "jul": 7,
    "july": 7,
    "aug": 8,
    "august": 8,
    "sep": 9,
    "sept": 9,
    "september": 9,
    "oct": 10,
    "october": 10,
    "nov": 11,
    "november": 11,
    "dec": 12,
    "december": 12,
}

_SECTION_ALIASES: dict[str, tuple[str, ...]] = {
    "experience": (
        "experience",
        "work experience",
        "professional experience",
        "employment history",
        "work history",
        "career history",
    ),
    "education": (
        "education",
        "academic background",
        "educational background",
        "academic qualifications",
        "academics",
    ),
    "projects": (
        "projects",
        "personal projects",
        "key projects",
        "academic projects",
        "selected projects",
        "notable projects",
    ),
    "certifications": (
        "certifications",
        "certificates",
        "licenses",
        "licenses & certifications",
        "licenses and certifications",
        "certifications & licenses",
        "professional certifications",
        "credentials",
    ),
    "other": (
        "summary",
        "professional summary",
        "profile",
        "objective",
        "about",
        "about me",
        "skills",
        "technical skills",
        "core competencies",
        "technologies",
        "awards",
        "honors",
        "publications",
        "languages",
        "interests",
        "volunteer",
        "references",
    ),
}

_HEADER_LOOKUP: dict[str, str] = {
    alias: canonical
    for canonical, aliases in _SECTION_ALIASES.items()
    for alias in aliases
}

_BULLET_PREFIX_RE = re.compile(r"^(?:[-*•▪◦‣–—>]|\d+[.)])\s+")
_EXPLICIT_YEARS_RE = re.compile(r"(?i)\b(\d+(?:\.\d+)?)\s*\+?\s*(?:years?|yrs?)\b")

_MONTH_NAMES_PATTERN = (
    r"Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|"
    r"Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?"
)
_DATE_TOKEN_PATTERN = (
    rf"(?:(?:{_MONTH_NAMES_PATTERN})\s*,?\s*(?:19|20)\d{{2}}|"
    r"(?:0?[1-9]|1[0-2])/(?:19|20)\d{2}|"
    r"(?:19|20)\d{2}-(?:0?[1-9]|1[0-2])|"
    r"\b(?:19|20)\d{2}\b)"
)
_END_TOKEN_PATTERN = rf"(?:{_DATE_TOKEN_PATTERN}|Present|Current|Now|Ongoing|Today|Till\s+Date)"
_DATE_RANGE_RE = re.compile(
    rf"(?i)({_DATE_TOKEN_PATTERN})\s*(?:-|–|—|\bto\b)\s*({_END_TOKEN_PATTERN})"
)
_MONTH_YEAR_RE = re.compile(rf"(?i)^({_MONTH_NAMES_PATTERN})\s*,?\s*((?:19|20)\d{{2}})$")
_SLASH_DATE_RE = re.compile(r"^(0?[1-9]|1[0-2])/((?:19|20)\d{2})$")
_ISO_MONTH_RE = re.compile(r"^((?:19|20)\d{2})-(0?[1-9]|1[0-2])$")
_YEAR_ONLY_RE = re.compile(r"^((?:19|20)\d{2})$")

_EDUCATION_LINE_HINT_RE = re.compile(
    r"(?i)\b(?:bachelor|master|phd|ph\.?\s*d\.?|doctorate|b\.?\s*tech|m\.?\s*tech|"
    r"b\.s\.|m\.s\.|b\.e\.|b\.a\.|mba|bsc|msc|associate|university|college|cgpa|gpa)\b"
)

_DEGREE_PATTERNS: list[tuple[int, re.Pattern[str], str]] = [
    (4, re.compile(r"(?i)\b(?:ph\.?\s*d\.?|doctor\s+of\s+philosophy|doctorate)\b"), "PhD"),
    (3, re.compile(r"(?i)\b(?:master\s+of\s+science|m\.?\s*s\.?\s*c\.?|m\.s\.)\b"), "Master of Science"),
    (3, re.compile(r"(?i)\b(?:master\s+of\s+technology|m\.?\s*tech)\b"), "Master of Technology"),
    (3, re.compile(r"(?i)\b(?:master\s+of\s+engineering|m\.?\s*eng)\b"), "Master of Engineering"),
    (3, re.compile(r"(?i)\b(?:master\s+of\s+business\s+administration|m\.?\s*b\.?\s*a\.?)\b"), "MBA"),
    (3, re.compile(r"(?i)\b(?:master\s+of\s+arts|m\.a\.)\b"), "Master of Arts"),
    (3, re.compile(r"(?i)\bmaster(?:'s|s)?(?:\s+degree)?\b"), "Master"),
    (2, re.compile(r"(?i)\b(?:bachelor\s+of\s+technology|b\.?\s*tech)\b"), "Bachelor of Technology"),
    (2, re.compile(r"(?i)\b(?:bachelor\s+of\s+science|b\.?\s*s\.?\s*c\.?|b\.s\.)\b"), "Bachelor of Science"),
    (2, re.compile(r"(?i)\b(?:bachelor\s+of\s+engineering|b\.?\s*e\.)\b"), "Bachelor of Engineering"),
    (2, re.compile(r"(?i)\b(?:bachelor\s+of\s+arts|b\.a\.)\b"), "Bachelor of Arts"),
    (2, re.compile(r"(?i)\bbachelor(?:'s|s)?(?:\s+degree)?\b"), "Bachelor"),
    (
        1,
        re.compile(
            r"(?i)\b(?:associate(?:'s|s)?(?:\s+of\s+(?:science|arts|applied\s+science))?(?:\s+degree)?|a\.s\.|a\.a\.)\b"
        ),
        "Associate",
    ),
]

_SHORT_DEGREE_PATTERNS: list[tuple[int, re.Pattern[str], str]] = [
    (
        3,
        re.compile(r"\bMS\b(?:\s+(?:in|of)\b)?(?!\s+(?:Office|Word|Excel|Access|SQL|Project|DOS|Windows))"),
        "Master of Science",
    ),
    (3, re.compile(r"\bMA\b(?:\s+(?:in|of)\b)"), "Master of Arts"),
    (2, re.compile(r"\bBS\b(?:\s+(?:in|of)\b)?"), "Bachelor of Science"),
    (2, re.compile(r"\bBA\b(?:\s+(?:in|of)\b)?"), "Bachelor of Arts"),
    (2, re.compile(r"\bBE\b(?:\s+(?:in|of)\b)"), "Bachelor of Engineering"),
]

_CERT_PATTERNS: list[re.Pattern[str]] = [
    re.compile(
        r"(?i)\bAWS\s+Certified\s+(?:Solutions\s+Architect|Developer|SysOps\s+Administrator|"
        r"DevOps\s+Engineer|Cloud\s+Practitioner|Machine\s+Learning|Data\s+Engineer)"
        r"(?:\s*[-–]\s*(?:Associate|Professional|Specialty))?\b"
    ),
    re.compile(r"(?i)\bCertified\s+Kubernetes\s+(?:Administrator|Application\s+Developer|Security\s+Specialist)\b"),
    re.compile(r"\b(?:CKA|CKAD|CKS)\b"),
    re.compile(r"\bPMP\b"),
    re.compile(r"(?i)\bProject\s+Management\s+Professional\b"),
    re.compile(r"\b(?:CISSP|CISM|TOGAF)\b"),
    re.compile(r"(?i)\bCompTIA\s+(?:Security\+|Network\+|A\+)\b"),
    re.compile(r"(?i)\bGoogle\s+Cloud\s+(?:Certified|Professional\s+[A-Za-z]+(?:\s+[A-Za-z]+){0,3})\b"),
    re.compile(r"(?i)\bMicrosoft\s+Certified:\s*[A-Za-z0-9 \-]+"),
    re.compile(r"\bAZ-(?:900|104|204|305|400)\b"),
    re.compile(r"(?i)\b(?:HashiCorp\s+Certified:\s*)?Terraform\s+Associate\b"),
    re.compile(r"(?i)\bCertified\s+Scrum\s*Master\b"),
    re.compile(r"\bCSM\b"),
]


class ProfileExtractor(BaseExtractor):
    """
    Extracts structured candidate profile attributes (experience_years, education,
    projects, certifications) from raw resume text using deterministic heuristics.
    Never raises on empty or malformed input.
    """

    def extract(self, text: str) -> dict[str, Any]:
        """
        Extract profile fields from resume text, returning safe defaults on empty
        or messy input.
        """
        default_result: dict[str, Any] = {
            "experience_years": None,
            "education": None,
            "projects": [],
            "certifications": [],
        }
        if not isinstance(text, str) or not text.strip():
            return default_result

        try:
            sections, line_sections = self._split_sections(text)
            return {
                "experience_years": self._extract_experience_years(text, line_sections),
                "education": self._extract_education(text, sections),
                "projects": self._extract_projects(sections),
                "certifications": self._extract_certifications(text, sections),
            }
        except Exception:
            return default_result

    def _split_sections(self, text: str) -> tuple[dict[str, list[str]], list[tuple[str, str]]]:
        sections: dict[str, list[str]] = {}
        line_sections: list[tuple[str, str]] = []
        current_section = "preamble"

        for raw_line in text.splitlines():
            stripped = raw_line.strip()
            if not stripped:
                continue

            header_candidate = re.sub(r"^[#*\s]+|[*:\s]+$", "", stripped).lower()
            if len(header_candidate) <= 60 and header_candidate in _HEADER_LOOKUP:
                current_section = _HEADER_LOOKUP[header_candidate]
                sections.setdefault(current_section, [])
                continue

            # Handle inline header such as "Projects: AI Resume Screener"
            inline_match = re.match(r"^[#*\s]*([A-Za-z &]+?)\s*:\s*(.+)$", stripped)
            if inline_match:
                inline_key = inline_match.group(1).strip().lower()
                inline_rest = inline_match.group(2).strip()
                if inline_key in _HEADER_LOOKUP:
                    current_section = _HEADER_LOOKUP[inline_key]
                    sections.setdefault(current_section, [])
                    if inline_rest:
                        sections[current_section].append(inline_rest)
                        line_sections.append((current_section, inline_rest))
                    continue

            sections.setdefault(current_section, []).append(stripped)
            line_sections.append((current_section, stripped))

        return sections, line_sections

    def _clean_item(self, line: str) -> str:
        cleaned = _BULLET_PREFIX_RE.sub("", line.strip())
        return cleaned.strip()

    def _parse_date_token(self, token: str, *, is_end: bool = False) -> int | None:
        clean = token.strip()
        lower = clean.lower()
        today = date.today()
        max_year = today.year + 1

        if is_end and lower in {"present", "current", "now", "ongoing", "today", "till date"}:
            return today.year * 12 + (today.month - 1)

        month_match = _MONTH_YEAR_RE.match(clean)
        if month_match:
            month_name = month_match.group(1).lower()
            year = int(month_match.group(2))
            month = _MONTH_MAP.get(month_name)
            if month and 1960 <= year <= max_year:
                return year * 12 + (month - 1)
            return None

        slash_match = _SLASH_DATE_RE.match(clean)
        if slash_match:
            month = int(slash_match.group(1))
            year = int(slash_match.group(2))
            if 1 <= month <= 12 and 1960 <= year <= max_year:
                return year * 12 + (month - 1)
            return None

        iso_match = _ISO_MONTH_RE.match(clean)
        if iso_match:
            year = int(iso_match.group(1))
            month = int(iso_match.group(2))
            if 1 <= month <= 12 and 1960 <= year <= max_year:
                return year * 12 + (month - 1)
            return None

        year_match = _YEAR_ONLY_RE.match(clean)
        if year_match:
            year = int(year_match.group(1))
            if 1960 <= year <= max_year:
                return year * 12
            return None

        return None

    def _merge_intervals(self, intervals: list[tuple[int, int]]) -> int:
        if not intervals:
            return 0
        sorted_intervals = sorted(intervals)
        merged: list[tuple[int, int]] = [sorted_intervals[0]]
        for start, end in sorted_intervals[1:]:
            prev_start, prev_end = merged[-1]
            if start <= prev_end:
                merged[-1] = (prev_start, max(prev_end, end))
            else:
                merged.append((start, end))
        return sum(end - start for start, end in merged)

    def _extract_experience_years(
        self,
        text: str,
        line_sections: list[tuple[str, str]],
    ) -> float | None:
        explicit_candidates: list[float] = []
        date_intervals: list[tuple[int, int]] = []

        for section, line in line_sections:
            if section in {"education", "certifications", "projects"}:
                continue
            is_edu_line = section != "experience" and bool(_EDUCATION_LINE_HINT_RE.search(line))

            if not is_edu_line:
                for match in _EXPLICIT_YEARS_RE.finditer(line):
                    try:
                        val = float(match.group(1))
                    except ValueError:
                        continue
                    if 0.0 < val <= 55.0:
                        explicit_candidates.append(val)

                for range_match in _DATE_RANGE_RE.finditer(line):
                    start_ym = self._parse_date_token(range_match.group(1), is_end=False)
                    end_ym = self._parse_date_token(range_match.group(2), is_end=True)
                    if start_ym is not None and end_ym is not None and end_ym > start_ym:
                        # Cap single bogus spans > 55 years
                        if (end_ym - start_ym) <= 55 * 12:
                            date_intervals.append((start_ym, end_ym))

        explicit_years = max(explicit_candidates) if explicit_candidates else None
        total_months = self._merge_intervals(date_intervals)
        range_years = round(total_months / 12.0, 1) if total_months > 0 else None

        if explicit_years is not None and range_years is not None:
            return round(max(explicit_years, range_years), 1)
        if explicit_years is not None:
            return round(explicit_years, 1)
        if range_years is not None:
            return range_years
        return None

    def _extract_education(self, text: str, sections: dict[str, list[str]]) -> str | None:
        edu_lines = sections.get("education", [])
        edu_text = "\n".join(edu_lines)

        best_match: tuple[int, str] | None = None

        # Search full text for explicit degree patterns, and education section (or "in/of" context)
        # for short acronyms like BS/MS, always selecting the highest degree tier.
        for tier, pattern, label in _DEGREE_PATTERNS:
            if pattern.search(text):
                if best_match is None or tier > best_match[0]:
                    best_match = (tier, label)

        short_targets = [edu_text, text] if edu_text else [text]
        for target in short_targets:
            for tier, pattern, label in _SHORT_DEGREE_PATTERNS:
                for match in pattern.finditer(target):
                    matched_str = match.group(0)
                    has_preposition = bool(re.search(r"\b(?:in|of)\b", matched_str))
                    if target is edu_text or has_preposition:
                        if best_match is None or tier > best_match[0]:
                            best_match = (tier, label)

        if best_match is not None:
            return best_match[1]

        for line in edu_lines:
            cleaned = self._clean_item(line)
            if cleaned:
                return cleaned[:200]
        return None

    def _extract_projects(self, sections: dict[str, list[str]]) -> list[str]:
        projects: list[str] = []
        seen: set[str] = set()
        for line in sections.get("projects", []):
            cleaned = self._clean_item(line)
            if cleaned:
                key = cleaned.lower()
                if key not in seen:
                    seen.add(key)
                    projects.append(cleaned)
        return projects

    def _extract_certifications(self, text: str, sections: dict[str, list[str]]) -> list[str]:
        certifications: list[str] = []
        seen_lower: list[str] = []

        for line in sections.get("certifications", []):
            cleaned = self._clean_item(line)
            if cleaned:
                key = cleaned.lower()
                if key not in seen_lower:
                    seen_lower.append(key)
                    certifications.append(cleaned)

        for pattern in _CERT_PATTERNS:
            for match in pattern.finditer(text):
                cert = re.sub(r"\s+", " ", match.group(0)).strip()
                cert_key = cert.lower()
                if any(cert_key in existing or existing in cert_key for existing in seen_lower):
                    continue
                seen_lower.append(cert_key)
                certifications.append(cert)

        return certifications
