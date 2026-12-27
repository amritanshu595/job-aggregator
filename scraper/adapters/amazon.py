from datetime import datetime, timezone
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_posted_date(value: str | None) -> datetime | None:
    if not value:
        return None
    try:
        return datetime.strptime(value.strip(), "%B %d, %Y").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


class AmazonAdapter(BaseAdapter):
    BASE_URL = "https://www.amazon.jobs"
    SEARCH_URL = "https://www.amazon.jobs/en/search.json"
    RESULT_LIMIT = 100
    MAX_OFFSET = 10000

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        country = config.get("country", "IND")
        offset = 0
        jobs: list[NormalizedJob] = []

        while offset < self.MAX_OFFSET:
            params = {
                "result_limit": self.RESULT_LIMIT,
                "offset": offset,
                "sort": "recent",
                "normalized_country_code[]": country,
            }
            payload = self.get_json(self.SEARCH_URL, params=params)
            raw_jobs = payload.get("jobs", []) if isinstance(payload, dict) else []
            if not raw_jobs:
                break

            for item in raw_jobs:
                external_id = item.get("id_icims") or item.get("id")
                title = (item.get("title") or "").strip()
                job_path = (item.get("job_path") or "").strip()
                if not external_id or not title or not job_path:
                    continue

                location = (item.get("normalized_location") or item.get("location") or "").strip()
                locations = [location] if location else []
                department = (item.get("job_category") or item.get("business_category") or "").strip() or None

                jobs.append(
                    NormalizedJob(
                        external_id=str(external_id),
                        title=title,
                        department=department,
                        locations=locations,
                        work_mode=None,
                        apply_url=f"{self.BASE_URL}{job_path}",
                        posted_at=_parse_posted_date(item.get("posted_date")),
                    )
                )

            if len(raw_jobs) < self.RESULT_LIMIT:
                break

            offset += self.RESULT_LIMIT
            if offset < self.MAX_OFFSET:
                self.polite_sleep()

        return jobs
