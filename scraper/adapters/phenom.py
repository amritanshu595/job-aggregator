from datetime import datetime
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


def _parse_iso(value: str | None) -> datetime | None:
    if not value:
        return None
    text = value.strip()
    try:
        if text.endswith("+0000"):
            text = f"{text[:-5]}+00:00"
        return datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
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


class PhenomAdapter(BaseAdapter):
    PAGE_SIZE = 50

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        base_url = config["base_url"].rstrip("/")
        api_url = f"{base_url}/widgets"
        lang = config.get("lang", "en_global")
        country = config.get("country", "global")
        page_id = config.get("page_id", "page11")
        selected_fields = config.get("selected_fields") or {}
        max_pages = int(config.get("max_pages", 10))

        offset = 0
        page = 0
        total_hits = 0
        jobs: list[NormalizedJob] = []

        while page < max_pages:
            body = {
                "lang": lang,
                "deviceType": "desktop",
                "country": country,
                "pageName": "search-results",
                "ddoKey": "refineSearch",
                "sortBy": "",
                "subsearch": "",
                "from": offset,
                "jobs": True,
                "counts": True,
                "all_fields": ["country", "city", "category", "type"],
                "size": self.PAGE_SIZE,
                "clearAll": False,
                "jdsource": "facets",
                "isSliderEnable": False,
                "pageId": page_id,
                "siteType": "external",
                "keywords": "",
                "global": True,
                "selected_fields": selected_fields,
                "locationData": {},
            }
            payload = self.post_json(
                api_url,
                json_body=body,
                headers={
                    "Accept": "application/json",
                    "Content-Type": "application/json",
                    "Origin": base_url,
                },
            )
            refine = payload.get("refineSearch", {}) if isinstance(payload, dict) else {}
            if isinstance(refine, dict):
                hits = int(refine.get("totalHits") or 0)
                if hits > 0:
                    total_hits = hits
                raw_jobs = (refine.get("data") or {}).get("jobs") or []
            else:
                raw_jobs = []

            if not raw_jobs:
                break

            for item in raw_jobs:
                job_id = item.get("jobId") or item.get("reqId")
                title = (item.get("title") or "").strip()
                apply_url = (item.get("applyUrl") or "").strip()
                if not job_id or not title or not apply_url:
                    continue

                multi_loc = item.get("multi_location") or []
                locations = [str(loc).strip() for loc in multi_loc if str(loc).strip()]
                if not locations:
                    single_loc = (item.get("location") or "").strip()
                    if single_loc:
                        locations = [single_loc]

                department = (item.get("category") or "").strip() or None
                work_mode = _normalize_work_mode(item.get("RemoteType"))

                jobs.append(
                    NormalizedJob(
                        external_id=str(job_id),
                        title=title,
                        department=department,
                        locations=locations,
                        work_mode=work_mode,
                        apply_url=apply_url,
                        posted_at=_parse_iso(item.get("postedDate")),
                    )
                )

            offset += self.PAGE_SIZE
            page += 1
            if (total_hits > 0 and offset >= total_hits) or len(raw_jobs) < self.PAGE_SIZE or page >= max_pages:
                break
            self.polite_sleep()

        return jobs
