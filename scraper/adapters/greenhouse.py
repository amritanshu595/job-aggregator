from datetime import datetime
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None


class GreenhouseAdapter(BaseAdapter):
    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        board_token = config["board_token"]
        url = f"https://boards-api.greenhouse.io/v1/boards/{board_token}/jobs"
        payload = self.get_json(url)
        raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []

        jobs: list[NormalizedJob] = []
        for item in raw_jobs:
            job_id = item.get("id")
            title = (item.get("title") or "").strip()
            apply_url = (item.get("absolute_url") or "").strip()
            if job_id is None or not title or not apply_url:
                continue

            departments = [
                d.get("name", "").strip()
                for d in (item.get("departments") or [])
                if isinstance(d, dict) and d.get("name")
            ]
            department = ", ".join(departments) or None

            location_name = (
                (item.get("location") or {}).get("name", "").strip()
                if isinstance(item.get("location"), dict)
                else ""
            )
            locations = [location_name] if location_name else []

            jobs.append(
                NormalizedJob(
                    external_id=str(job_id),
                    title=title,
                    department=department,
                    locations=locations,
                    work_mode=None,
                    apply_url=apply_url,
                    posted_at=_parse_iso(item.get("updated_at")),
                )
            )

        return jobs
