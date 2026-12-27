from datetime import datetime, timezone
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_epoch(value: Any) -> datetime | None:
    if value is None:
        return None
    try:
        return datetime.fromtimestamp(int(value), tz=timezone.utc)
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


class EightfoldAdapter(BaseAdapter):
    PAGE_SIZE = 10

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        base_url = config.get("base_url", "https://apply.careers.microsoft.com").rstrip("/")
        domain = config.get("domain", "microsoft.com")
        location = config.get("location", "India")
        query = config.get("query", "")
        max_pages = int(config.get("max_pages", 30))

        api_url = f"{base_url}/api/pcsx/search"
        start = 0
        page = 0
        jobs: list[NormalizedJob] = []

        while page < max_pages:
            params = {
                "domain": domain,
                "query": query,
                "location": location,
                "start": start,
                "num": self.PAGE_SIZE,
            }
            payload = self.get_json(api_url, params=params)
            data = payload.get("data", {}) if isinstance(payload, dict) else {}
            positions = data.get("positions", []) if isinstance(data, dict) else []
            count = int(data.get("count", 0)) if isinstance(data, dict) else 0
            if not positions:
                break

            for item in positions:
                job_id = item.get("id")
                title = (item.get("name") or "").strip()
                position_url = (item.get("positionUrl") or "").strip()
                if job_id is None or not title or not position_url:
                    continue

                raw_locations = item.get("locations") or []
                locations = [str(loc).strip() for loc in raw_locations if str(loc).strip()]

                department = (item.get("department") or "").strip() or None
                work_mode = _normalize_work_mode(item.get("workLocationOption"))

                apply_url = (
                    position_url
                    if position_url.startswith("http")
                    else f"{base_url}{position_url}"
                )

                jobs.append(
                    NormalizedJob(
                        external_id=str(job_id),
                        title=title,
                        department=department,
                        locations=locations,
                        work_mode=work_mode,
                        apply_url=apply_url,
                        posted_at=_parse_epoch(item.get("postedTs")),
                    )
                )

            start += self.PAGE_SIZE
            page += 1
            if start >= count or len(positions) < self.PAGE_SIZE or page >= max_pages:
                break
            self.polite_sleep()

        return jobs
