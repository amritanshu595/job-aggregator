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


def _normalize_work_mode(item: dict[str, Any]) -> str | None:
    loc = item.get("location") if isinstance(item.get("location"), dict) else {}
    if loc.get("hybrid"):
        return "hybrid"
    if loc.get("remote"):
        return "remote"
    return None


class SmartRecruitersAdapter(BaseAdapter):
    PAGE_LIMIT = 100

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        company_id = config["company_id"]
        api_url = f"https://api.smartrecruiters.com/v1/companies/{company_id}/postings"
        max_pages = int(config.get("max_pages", 20))

        offset = 0
        page = 0
        jobs: list[NormalizedJob] = []

        while page < max_pages:
            params: dict[str, Any] = {
                "limit": self.PAGE_LIMIT,
                "offset": offset,
            }
            if config.get("country"):
                params["country"] = config["country"]

            payload = self.get_json(api_url, params=params)
            content = payload.get("content", []) if isinstance(payload, dict) else []
            total_found = int(payload.get("totalFound", 0)) if isinstance(payload, dict) else 0
            if not content:
                break

            for item in content:
                job_id = item.get("id")
                title = (item.get("name") or "").strip()
                if not job_id or not title:
                    continue

                dept = item.get("department")
                department = (
                    (dept.get("label") or "").strip() or None
                    if isinstance(dept, dict)
                    else None
                )

                loc = item.get("location") if isinstance(item.get("location"), dict) else {}
                city = (loc.get("city") or "").strip()
                country = (loc.get("country") or "").strip().upper()
                loc_parts = [p for p in (city, country) if p]
                locations = [", ".join(loc_parts)] if loc_parts else []

                apply_url = f"https://jobs.smartrecruiters.com/{company_id}/{job_id}"

                jobs.append(
                    NormalizedJob(
                        external_id=str(job_id),
                        title=title,
                        department=department,
                        locations=locations,
                        work_mode=_normalize_work_mode(item),
                        apply_url=apply_url,
                        posted_at=_parse_iso(item.get("releasedDate")),
                    )
                )

            offset += self.PAGE_LIMIT
            page += 1
            if offset >= total_found or len(content) < self.PAGE_LIMIT or page >= max_pages:
                break
            self.polite_sleep()

        return jobs
