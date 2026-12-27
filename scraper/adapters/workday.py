import time
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob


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


class WorkdayAdapter(BaseAdapter):
    PAGE_LIMIT = 20

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        tenant = config["tenant"]
        wd_instance = config["wd_instance"]
        site = config["site"]
        host = config.get("base_url") or f"https://{tenant}.{wd_instance}.myworkdayjobs.com"
        host = host.rstrip("/")
        api_url = f"{host}/wday/cxs/{tenant}/{site}/jobs"
        applied_facets = config.get("applied_facets") or {}
        max_pages = int(config.get("max_pages", 25))
        delay_seconds = float(config.get("delay_seconds", 3.0))

        offset = 0
        page = 0
        total = 0
        jobs: list[NormalizedJob] = []

        while page < max_pages:
            body = {
                "appliedFacets": applied_facets,
                "limit": self.PAGE_LIMIT,
                "offset": offset,
                "searchText": config.get("search_text", ""),
            }
            payload = self.post_json(
                api_url,
                json_body=body,
                headers={"Accept": "application/json", "Content-Type": "application/json"},
            )
            postings = payload.get("jobPostings", []) if isinstance(payload, dict) else []
            page_total = int(payload.get("total", 0)) if isinstance(payload, dict) else 0
            if page_total > 0:
                total = page_total
            if not postings:
                break

            for item in postings:
                external_path = (item.get("externalPath") or "").strip()
                title = (item.get("title") or "").strip()
                if not external_path or not title:
                    continue

                bullet_fields = item.get("bulletFields") or []
                req_id = str(bullet_fields[0]).strip() if bullet_fields else ""
                external_id = req_id or external_path

                locations_text = (item.get("locationsText") or "").strip()
                locations = [locations_text] if locations_text else []

                work_mode = _normalize_work_mode(item.get("remoteType")) or _normalize_work_mode(locations_text)

                if external_path.startswith("http"):
                    apply_url = external_path
                else:
                    apply_url = f"{host}/{site}{external_path}"

                jobs.append(
                    NormalizedJob(
                        external_id=external_id,
                        title=title,
                        department=None,
                        locations=locations,
                        work_mode=work_mode,
                        apply_url=apply_url,
                        posted_at=None,
                    )
                )

            offset += self.PAGE_LIMIT
            page += 1
            if (total > 0 and offset >= total) or len(postings) < self.PAGE_LIMIT or page >= max_pages:
                break
            time.sleep(delay_seconds)

        return jobs
