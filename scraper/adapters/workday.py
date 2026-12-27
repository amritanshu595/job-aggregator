import random
import time
from typing import Any

import httpx

from scraper.adapters.base import BaseAdapter, RetryableHTTPError
from scraper.models import NormalizedJob

BROWSER_USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)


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


def _parse_retry_after(value: str | None) -> float | None:
    if not value:
        return None
    try:
        seconds = float(value.strip())
        return max(seconds, 1.0)
    except ValueError:
        return None


class WorkdayAdapter(BaseAdapter):
    PAGE_LIMIT = 20
    DEFAULT_DELAY_SECONDS = 4.0
    RATE_LIMIT_BACKOFFS = (15.0, 30.0, 60.0)
    MAX_RETRIES = 3

    def _post_with_retries(
        self,
        client: httpx.Client,
        api_url: str,
        body: dict[str, Any],
    ) -> Any:
        for attempt in range(self.MAX_RETRIES + 1):
            try:
                response = client.post(api_url, json=body)
            except httpx.TransportError as exc:
                if attempt >= self.MAX_RETRIES:
                    raise RetryableHTTPError(f"Transport error for {api_url}: {exc}") from exc
                wait_s = min(2.0 ** (attempt + 1), 16.0) + random.uniform(0.5, 1.5)
                print(
                    f"  [workday] transport error for {api_url}; "
                    f"retrying in {wait_s:.1f}s ({attempt + 1}/{self.MAX_RETRIES})"
                )
                time.sleep(wait_s)
                continue

            if response.status_code == 429:
                if attempt >= self.MAX_RETRIES:
                    raise RetryableHTTPError(f"HTTP 429 for {api_url}")
                retry_after = _parse_retry_after(response.headers.get("Retry-After"))
                base_wait = retry_after if retry_after is not None else self.RATE_LIMIT_BACKOFFS[attempt]
                wait_s = base_wait + random.uniform(0.5, 1.5)
                print(
                    f"  [workday] HTTP 429 for {api_url}; "
                    f"backing off {wait_s:.1f}s ({attempt + 1}/{self.MAX_RETRIES})"
                )
                time.sleep(wait_s)
                continue

            if response.status_code >= 500:
                if attempt >= self.MAX_RETRIES:
                    raise RetryableHTTPError(f"HTTP {response.status_code} for {api_url}")
                wait_s = min(2.0 ** (attempt + 1), 16.0) + random.uniform(0.5, 1.5)
                print(
                    f"  [workday] HTTP {response.status_code} for {api_url}; "
                    f"retrying in {wait_s:.1f}s ({attempt + 1}/{self.MAX_RETRIES})"
                )
                time.sleep(wait_s)
                continue

            response.raise_for_status()
            return response.json()

        raise RetryableHTTPError(f"Exhausted retries for {api_url}")

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        tenant = config["tenant"]
        wd_instance = config["wd_instance"]
        site = config["site"]
        host = config.get("base_url") or f"https://{tenant}.{wd_instance}.myworkdayjobs.com"
        host = host.rstrip("/")
        api_url = f"{host}/wday/cxs/{tenant}/{site}/jobs"
        applied_facets = config.get("applied_facets") or {}
        max_pages = int(config.get("max_pages", 25))
        delay_seconds = max(float(config.get("delay_seconds", self.DEFAULT_DELAY_SECONDS)), self.DEFAULT_DELAY_SECONDS)

        headers = {
            "User-Agent": BROWSER_USER_AGENT,
            "Accept": "application/json",
            "Content-Type": "application/json",
            "Origin": host,
            "Referer": f"{host}/{site}",
        }

        offset = 0
        page = 0
        total = 0
        jobs: list[NormalizedJob] = []

        with httpx.Client(headers=headers, timeout=30.0, follow_redirects=True) as client:
            while page < max_pages:
                body = {
                    "appliedFacets": applied_facets,
                    "limit": self.PAGE_LIMIT,
                    "offset": offset,
                    "searchText": config.get("search_text", ""),
                }
                payload = self._post_with_retries(client, api_url, body)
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
                time.sleep(delay_seconds + random.uniform(0.5, 1.5))

        return jobs
