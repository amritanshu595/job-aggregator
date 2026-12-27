import html
import re
from typing import Any

from scraper.adapters.base import BaseAdapter
from scraper.models import NormalizedJob

_ROW_RE = re.compile(
    r'<a\s+href="(/company/careers/details/(\d+))"[^>]*>(.*?)</a>\s*</td>\s*<td[^>]*>(.*?)</td>',
    re.S | re.I,
)
_TAG_RE = re.compile(r"<[^>]+>")


def _clean_text(raw: str) -> str:
    return html.unescape(_TAG_RE.sub("", raw)).strip()


def _infer_work_mode(location_text: str) -> str | None:
    lowered = location_text.lower()
    if "remote" in lowered:
        return "remote"
    if "hybrid" in lowered:
        return "hybrid"
    return None


class AtlassianAdapter(BaseAdapter):
    JOBS_URL = "https://www.atlassian.com/company/careers/all-jobs"
    BASE_URL = "https://www.atlassian.com"
    HEADERS = {"User-Agent": "Mozilla/5.0"}

    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        url = config.get("url", self.JOBS_URL)
        markup = self.get_text(url, headers=self.HEADERS)

        jobs: list[NormalizedJob] = []
        seen_ids: set[str] = set()

        for match in _ROW_RE.finditer(markup):
            path, job_id, raw_title, raw_location = match.groups()
            if job_id in seen_ids:
                continue

            title = _clean_text(raw_title)
            if not title:
                continue

            location_text = _clean_text(raw_location)
            locations = [location_text] if location_text else []
            seen_ids.add(job_id)

            jobs.append(
                NormalizedJob(
                    external_id=job_id,
                    title=title,
                    department=None,
                    locations=locations,
                    work_mode=_infer_work_mode(location_text),
                    apply_url=f"{self.BASE_URL}{path}",
                    posted_at=None,
                )
            )

        return jobs
