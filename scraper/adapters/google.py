from datetime import datetime, timezone
import json
import re
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob

_DS1_RE = re.compile(
    r"AF_initDataCallback\(\{key:\s*'ds:1'.*?data:(.*?), sideChannel:",
    re.S,
)


def _parse_epoch_pair(value: Any) -> datetime | None:
    if isinstance(value, list) and value:
        try:
            return datetime.fromtimestamp(int(value[0]), tz=timezone.utc)
        except (TypeError, ValueError, OSError):
            return None
    return None


def _extract_locations(raw_locations: Any) -> list[str]:
    if not isinstance(raw_locations, list):
        return []
    locations: list[str] = []
    for loc in raw_locations:
        if isinstance(loc, list) and loc and isinstance(loc[0], str):
            label = loc[0].strip()
            if label and label not in locations:
                locations.append(label)
    return locations


class GoogleAdapter(BaseAdapter):
    RESULTS_URL = "https://www.google.com/about/careers/applications/jobs/results/"
    HEADERS = {"User-Agent": "Mozilla/5.0"}

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        location = config.get("location", "India")
        max_pages = int(config.get("max_pages", 15))
        jobs: list[NormalizedJob] = []

        for page in range(1, max_pages + 1):
            params: dict[str, Any] = {"page": page}
            if location:
                params["location"] = location

            html = self.get_text(self.RESULTS_URL, params=params, headers=self.HEADERS)
            match = _DS1_RE.search(html)
            if not match:
                break

            payload = json.loads(match.group(1))
            if not isinstance(payload, list) or not payload:
                break

            raw_jobs = payload[0] if isinstance(payload[0], list) else []
            if not raw_jobs:
                break

            total_count = int(payload[2]) if len(payload) > 2 and isinstance(payload[2], int) else 0
            page_size = int(payload[3]) if len(payload) > 3 and isinstance(payload[3], int) else 20

            for item in raw_jobs:
                if not isinstance(item, list) or len(item) < 2:
                    continue
                job_id = item[0]
                title = str(item[1] or "").strip()
                if not job_id or not title:
                    continue

                locations = _extract_locations(item[9] if len(item) > 9 else None)
                posted_at = _parse_epoch_pair(item[12] if len(item) > 12 else None)
                apply_url = f"https://www.google.com/about/careers/applications/jobs/results/{job_id}"

                jobs.append(
                    NormalizedJob(
                        external_id=str(job_id),
                        title=title,
                        department=None,
                        locations=locations,
                        work_mode=None,
                        apply_url=apply_url,
                        posted_at=posted_at,
                    )
                )

            if len(raw_jobs) < page_size or (total_count > 0 and page * page_size >= total_count):
                break
            if page < max_pages:
                self.polite_sleep()

        return jobs
