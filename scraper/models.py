from dataclasses import dataclass
from datetime import datetime


@dataclass(slots=True)
class NormalizedJob:
    external_id: str
    title: str
    department: str | None
    locations: list[str]
    work_mode: str | None
    apply_url: str
    posted_at: datetime | None
    experience_level: str = "unspecified"
    role_category: str = "other"
