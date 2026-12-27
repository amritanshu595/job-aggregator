from datetime import datetime, timezone
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_date(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip()
    try:
        if "T" in text:
            return datetime.fromisoformat(text.replace("Z", "+00:00"))
        return datetime.strptime(text[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def _normalize_work_mode(workplace_type: str | None, code: str | None) -> str | None:
    combined = f"{workplace_type or ''} {code or ''}".lower()
    if "remote" in combined:
        return "remote"
    if "hybrid" in combined:
        return "hybrid"
    if "onsite" in combined or "on-site" in combined or "office" in combined:
        return "onsite"
    return None


class OracleHCMAdapter(BaseAdapter):
    PAGE_LIMIT = 25

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        base_url = config["base_url"].rstrip("/")
        site_number = config.get("site_number", "CX_1001")
        max_pages = int(config.get("max_pages", 20))
        api_url = f"{base_url}/hcmRestApi/resources/latest/recruitingCEJobRequisitions"

        offset = 0
        page = 0
        total = 0
        jobs: list[NormalizedJob] = []

        while page < max_pages:
            finder = f"findReqs;siteNumber={site_number},limit={self.PAGE_LIMIT},offset={offset}"
            params = {
                "onlyData": "true",
                "expand": "requisitionList.secondaryLocations",
                "finder": finder,
            }
            payload = self.get_json(api_url, params=params)
            items = payload.get("items", []) if isinstance(payload, dict) else []
            if not items or not isinstance(items[0], dict):
                break

            first = items[0]
            page_total = int(first.get("TotalJobsCount") or 0)
            if page_total > 0:
                total = page_total

            requisitions = first.get("requisitionList") or []
            if not requisitions:
                break

            for item in requisitions:
                job_id = item.get("Id")
                title = (item.get("Title") or "").strip()
                if not job_id or not title:
                    continue

                locations: list[str] = []
                primary = (item.get("PrimaryLocation") or "").strip()
                if primary:
                    locations.append(primary)
                for sec in item.get("secondaryLocations") or []:
                    if isinstance(sec, dict):
                        sec_name = (sec.get("Name") or "").strip()
                        if sec_name and sec_name not in locations:
                            locations.append(sec_name)

                department = (
                    (item.get("Department") or item.get("JobFunction") or item.get("JobFamily") or "")
                    .strip()
                    or None
                )
                work_mode = _normalize_work_mode(item.get("WorkplaceType"), item.get("WorkplaceTypeCode"))
                apply_url = f"{base_url}/hcmUI/CandidateExperience/en/sites/{site_number}/job/{job_id}"

                jobs.append(
                    NormalizedJob(
                        external_id=str(job_id),
                        title=title,
                        department=department,
                        locations=locations,
                        work_mode=work_mode,
                        apply_url=apply_url,
                        posted_at=_parse_date(item.get("PostedDate")),
                    )
                )

            offset += self.PAGE_LIMIT
            page += 1
            if (total > 0 and offset >= total) or len(requisitions) < self.PAGE_LIMIT or page >= max_pages:
                break
            self.polite_sleep()

        return jobs
