import re

_ROLE_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "ml",
        re.compile(
            r"\b("
            r"machine\s+learning|ml\s+engineer|ai\s+engineer|applied\s+scientist|"
            r"data\s+scientist|nlp|computer\s+vision|deep\s+learning|llm|genai|ai\s+research"
            r")\b",
            re.IGNORECASE,
        ),
    ),
    (
        "data",
        re.compile(
            r"\b("
            r"data\s+engineer|data\s+analyst|analytics\s+engineer|bi\s+engineer|"
            r"business\s+intelligence|etl|big\s+data"
            r")\b",
            re.IGNORECASE,
        ),
    ),
    (
        "devops",
        re.compile(
            r"\b("
            r"devops|sre|site\s+reliability|cloud\s+engineer|platform\s+engineer|"
            r"infrastructure\s+engineer|kubernetes"
            r")\b",
            re.IGNORECASE,
        ),
    ),
    (
        "swe",
        re.compile(
            r"\b("
            r"software|sde|developer|backend|back-end|frontend|front-end|"
            r"full\s+stack|fullstack|full-stack|mobile|android|ios|web\s+engineer|"
            r"systems\s+engineer|firmware|qa\s+engineer|sdet|automation\s+engineer|"
            r"programmer|graduate\s+engineer|tech\s+intern"
            r")\b",
            re.IGNORECASE,
        ),
    ),
]

_SENIOR_RE = re.compile(
    r"(?:"
    r"\b(?:senior|sr\.?|staff|principal|lead|manager|mgr\.?|director|vp|vice\s+president|"
    r"head\s+of|chief|architect|distinguished|fellow|partner|"
    r"ii|iii|iv|v|"
    r"sde[\s\-]?2|sde[\s\-]?ii|sde[\s\-]?3|sde[\s\-]?iii|"
    r"engineer[\s\-]?[23]|engineer[\s\-]?ii|engineer[\s\-]?iii|"
    r"scientist[\s\-]?[23]|analyst[\s\-]?[23]|developer[\s\-]?[23]|"
    r"level[\s\-]?[23]|l5|l6|l7|ic4|ic5|m1|m2)\b"
    r"|"
    r"\b(?:[3-9]|1\d)\s*(?:-|–|\bto\b)\s*\d+\s*(?:years?|yrs?)\b"
    r"|"
    r"\b(?:[3-9]|1\d)\s*\+\s*(?:years?|yrs?)\b"
    r"|"
    r"(?<!\d)(?:4|5|6|7|8|10)\+"
    r")",
    re.IGNORECASE,
)

_FRESHER_RE = re.compile(
    r"(?:"
    r"\b(?:intern|internship|fresher|new\s+grad|university\s+graduate|"
    r"recent\s+graduate|campus|entry[\s\-]level|junior|jr\.?|associate|"
    r"trainee|apprentice|early\s+career|"
    r"sde[\s\-]?1|sde[\s\-]?i|engineer[\s\-]?1|engineer[\s\-]?i|"
    r"level[\s\-]?1|l3|l4|ic1|ic2)\b"
    r"|"
    r"\b(?:0[\s\-]1|0[\s\-]2|1[\s\-]2)\b"
    r")",
    re.IGNORECASE,
)


def _match_role(text: str) -> str | None:
    for category, pattern in _ROLE_PATTERNS:
        if pattern.search(text):
            return category
    return None


def classify_job(title: str, department: str | None = None) -> tuple[str, str, bool]:
    """Classify a job into (experience_level, role_category, should_keep)."""
    clean_title = (title or "").strip()
    clean_dept = (department or "").strip()

    role_category = _match_role(clean_title)
    if role_category is None and clean_dept:
        role_category = _match_role(clean_dept)
    if role_category is None:
        role_category = "other"

    if _SENIOR_RE.search(clean_title):
        experience_level = "senior"
    elif _FRESHER_RE.search(clean_title):
        experience_level = "fresher"
    else:
        experience_level = "unspecified"

    should_keep = role_category != "other" and experience_level in ("fresher", "unspecified")
    return experience_level, role_category, should_keep
