from datetime import datetime, timezone
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_ms_epoch(value: Any) -> datetime | None:
    if value is None:
        return None
    try:
        return datetime.fromtimestamp(int(value) / 1000, tz=timezone.utc)
    except (TypeError, ValueError, OSError):
        return None


def _normalize_work_mode(value: str | None) -> str | None:
    if not value:
        return None
    lowered = value.lower()
    if "remote" in lowered:
        return "remote"
    if "hybrid" in lowered:
        return "hybrid"
    if "onsite" in lowered or "on-site" in lowered or "office" in lowered:
        return "onsite"
    return None


class LeverAdapter(BaseAdapter):
    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        company_id = config["company_id"]
        url = f"https://api.lever.co/v0/postings/{company_id}"
        raw_jobs = self.get_json(url, params={"mode": "json"})
        if not isinstance(raw_jobs, list):
            return []

        jobs: list[NormalizedJob] = []
        for item in raw_jobs:
            job_id = item.get("id")
            title = (item.get("text") or "").strip()
            apply_url = (item.get("hostedUrl") or "").strip()
            if not job_id or not title or not apply_url:
                continue

            cats = item.get("categories") if isinstance(item.get("categories"), dict) else {}
            department = (cats.get("department") or cats.get("team") or "").strip() or None

            all_locs = cats.get("allLocations") or []
            locations = [str(loc).strip() for loc in all_locs if str(loc).strip()]
            if not locations:
                single_loc = (cats.get("location") or "").strip()
                if single_loc:
                    locations = [single_loc]

            jobs.append(
                NormalizedJob(
                    external_id=str(job_id),
                    title=title,
                    department=department,
                    locations=locations,
                    work_mode=_normalize_work_mode(item.get("workplaceType")),
                    apply_url=apply_url,
                    posted_at=_parse_ms_epoch(item.get("createdAt")),
                )
            )

        return jobs
