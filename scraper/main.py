import argparse
import os
import sys
import time
from pathlib import Path
from typing import Any

import httpx
import psycopg
from dotenv import load_dotenv

from scraper.adapters.amazon import AmazonAdapter
from scraper.adapters.atlassian import AtlassianAdapter
from scraper.adapters.base import BaseAdapter
from scraper.adapters.eightfold import EightfoldAdapter
from scraper.adapters.google import GoogleAdapter
from scraper.adapters.greenhouse import GreenhouseAdapter
from scraper.adapters.lever import LeverAdapter
from scraper.adapters.oracle_hcm import OracleHCMAdapter
from scraper.adapters.phenom import PhenomAdapter
from scraper.adapters.smartrecruiters import SmartRecruitersAdapter
from scraper.adapters.workday import WorkdayAdapter
from scraper.db import (
    expire_missing_jobs,
    finish_sync_run,
    get_enabled_companies,
    get_last_successful_fetched_count,
    purge_inactive_jobs,
    start_sync_run,
    upsert_jobs,
)
from scraper.filters import classify_job
from scraper.models import NormalizedJob

ROOT = Path(__file__).resolve().parent.parent

ADAPTERS: dict[str, type[BaseAdapter]] = {
    "greenhouse": GreenhouseAdapter,
    "amazon_custom": AmazonAdapter,
    "workday": WorkdayAdapter,
    "smartrecruiters": SmartRecruitersAdapter,
    "eightfold": EightfoldAdapter,
    "oracle_hcm": OracleHCMAdapter,
    "google_custom": GoogleAdapter,
    "icims": AtlassianAdapter,
    "phenom": PhenomAdapter,
    "lever": LeverAdapter,
}


def dedupe_jobs(jobs: list[NormalizedJob]) -> list[NormalizedJob]:
    seen: dict[str, NormalizedJob] = {}
    for job in jobs:
        if job.external_id not in seen:
            seen[job.external_id] = job
    return list(seen.values())


def classify_and_filter_jobs(jobs: list[NormalizedJob], apply_filter: bool) -> list[NormalizedJob]:
    kept: list[NormalizedJob] = []
    for job in jobs:
        exp_level, role_cat, should_keep = classify_job(job.title, job.department)
        job.experience_level = exp_level
        job.role_category = role_cat
        if not apply_filter or should_keep:
            kept.append(job)
    return kept


def interleave_by_ats(companies: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Round-robin companies grouped by ats_type so same-ATS portals never run back-to-back."""
    buckets: dict[str, list[dict[str, Any]]] = {}
    for company in companies:
        buckets.setdefault(company["ats_type"], []).append(company)

    ordered: list[dict[str, Any]] = []
    groups = sorted(buckets.values(), key=len, reverse=True)
    while any(groups):
        for group in groups:
            if group:
                ordered.append(group.pop(0))
    return ordered


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Sync jobs from enabled company ATS APIs.")
    parser.add_argument("--dry-run", action="store_true", help="Fetch and print without writing to DB.")
    parser.add_argument("--company", type=str, default=None, help="Sync a single enabled company slug.")
    parser.add_argument(
        "--no-filter",
        action="store_true",
        help="Disable role/experience filtering (still classifies and tags every job).",
    )
    return parser.parse_args()


def sync_company(
    conn: psycopg.Connection,
    company: dict[str, Any],
    dry_run: bool,
    apply_filter: bool,
) -> dict[str, Any]:
    slug = company["slug"]
    company_id = company["id"]
    ats_type = company["ats_type"]
    config = company["config"] or {}

    adapter_cls = ADAPTERS.get(ats_type)
    if adapter_cls is None:
        return {
            "slug": slug,
            "status": "skipped",
            "fetched": 0,
            "kept": 0,
            "new": 0,
            "closed": 0,
            "error": f"No adapter for ats_type={ats_type}",
        }

    if dry_run:
        with adapter_cls() as adapter:
            raw_jobs = dedupe_jobs(adapter.fetch_jobs(config))
        kept_jobs = classify_and_filter_jobs(raw_jobs, apply_filter=apply_filter)
        print(
            f"\n[{slug}] dry-run raw_fetched={len(raw_jobs)} "
            f"kept_after_filter={len(kept_jobs)}"
        )
        for job in kept_jobs[:5]:
            print(
                f"  - [{job.experience_level}/{job.role_category}] "
                f"{job.title} | {job.locations[:2]}"
            )
        return {
            "slug": slug,
            "status": "dry-run",
            "fetched": len(raw_jobs),
            "kept": len(kept_jobs),
            "new": 0,
            "closed": 0,
            "error": None,
        }

    run_id, run_started_at = start_sync_run(conn, company_id)
    raw_fetched = 0
    kept_count = 0
    try:
        with adapter_cls() as adapter:
            raw_jobs = dedupe_jobs(adapter.fetch_jobs(config))
        raw_fetched = len(raw_jobs)

        # Circuit breaker runs against RAW fetched count BEFORE filtering.
        prior_fetched = get_last_successful_fetched_count(conn, company_id)
        if raw_fetched == 0:
            msg = "Circuit breaker: fetched_count == 0"
            finish_sync_run(conn, run_id, company_id, "aborted", raw_fetched, 0, 0, msg)
            return {
                "slug": slug,
                "status": "aborted",
                "fetched": raw_fetched,
                "kept": 0,
                "new": 0,
                "closed": 0,
                "error": msg,
            }

        if prior_fetched > 10 and raw_fetched < prior_fetched * 0.3:
            msg = (
                f"Circuit breaker: raw_fetched={raw_fetched} dropped >70% "
                f"from prior_fetched={prior_fetched}"
            )
            finish_sync_run(conn, run_id, company_id, "aborted", raw_fetched, 0, 0, msg)
            return {
                "slug": slug,
                "status": "aborted",
                "fetched": raw_fetched,
                "kept": 0,
                "new": 0,
                "closed": 0,
                "error": msg,
            }

        kept_jobs = classify_and_filter_jobs(raw_jobs, apply_filter=apply_filter)
        kept_count = len(kept_jobs)

        new_count = upsert_jobs(conn, company_id, kept_jobs, run_started_at)
        closed_count = expire_missing_jobs(conn, company_id, run_started_at)
        conn.commit()
        finish_sync_run(conn, run_id, company_id, "success", raw_fetched, new_count, closed_count)
        return {
            "slug": slug,
            "status": "success",
            "fetched": raw_fetched,
            "kept": kept_count,
            "new": new_count,
            "closed": closed_count,
            "error": None,
        }
    except Exception as exc:
        conn.rollback()
        finish_sync_run(conn, run_id, company_id, "failed", raw_fetched, 0, 0, str(exc))
        return {
            "slug": slug,
            "status": "failed",
            "fetched": raw_fetched,
            "kept": kept_count,
            "new": 0,
            "closed": 0,
            "error": str(exc),
        }


def trigger_revalidate() -> None:
    revalidate_url = os.environ.get("REVALIDATE_URL", "").strip()
    revalidate_secret = os.environ.get("REVALIDATE_SECRET", "").strip()
    if not revalidate_url or not revalidate_secret:
        return

    try:
        response = httpx.post(
            revalidate_url,
            headers={"Authorization": f"Bearer {revalidate_secret}"},
            timeout=15.0,
        )
        if response.is_success:
            print(f"Revalidated frontend via {revalidate_url} (HTTP {response.status_code})")
        else:
            print(
                f"Warning: Revalidate request to {revalidate_url} returned HTTP {response.status_code}"
            )
    except Exception as exc:
        print(f"Warning: Revalidate request to {revalidate_url} failed: {exc}")


def main() -> None:
    load_dotenv(ROOT / ".env")
    args = parse_args()
    database_url = os.environ["DATABASE_URL"]
    apply_filter = not args.no_filter

    WORKDAY_COOLDOWN_SECONDS = 20.0
    WORKDAY_RETRY_WAIT_SECONDS = 45.0

    results: list[dict[str, Any]] = []
    results_by_slug: dict[str, int] = {}
    retry_workday: list[dict[str, Any]] = []
    last_workday_sync_at: float | None = None

    with psycopg.connect(database_url) as conn:
        companies = interleave_by_ats(get_enabled_companies(conn, slug=args.company))
        if not companies:
            print("No matching enabled companies found.")
            return

        for company in companies:
            is_workday = company["ats_type"] == "workday"
            if is_workday and last_workday_sync_at is not None:
                elapsed = time.monotonic() - last_workday_sync_at
                remaining = WORKDAY_COOLDOWN_SECONDS - elapsed
                if remaining > 0:
                    print(f"[{company['slug']}] Workday cooldown: waiting {remaining:.1f}s...")
                    time.sleep(remaining)

            try:
                result = sync_company(conn, company, args.dry_run, apply_filter)
            except Exception as exc:
                conn.rollback()
                result = {
                    "slug": company["slug"],
                    "status": "failed",
                    "fetched": 0,
                    "kept": 0,
                    "new": 0,
                    "closed": 0,
                    "error": str(exc),
                }

            if is_workday:
                last_workday_sync_at = time.monotonic()
                if result["status"] == "failed" and "429" in (result.get("error") or ""):
                    retry_workday.append(company)

            results_by_slug[company["slug"]] = len(results)
            results.append(result)

        if retry_workday:
            slugs = ", ".join(c["slug"] for c in retry_workday)
            print(
                f"\nWorkday 429 retry: waiting {WORKDAY_RETRY_WAIT_SECONDS:.0f}s "
                f"before retrying {slugs} once..."
            )
            time.sleep(WORKDAY_RETRY_WAIT_SECONDS)
            for idx, company in enumerate(retry_workday):
                if idx > 0:
                    print(f"[{company['slug']}] Workday cooldown: waiting {WORKDAY_COOLDOWN_SECONDS:.0f}s...")
                    time.sleep(WORKDAY_COOLDOWN_SECONDS)
                try:
                    retry_result = sync_company(conn, company, args.dry_run, apply_filter)
                except Exception as exc:
                    conn.rollback()
                    retry_result = {
                        "slug": company["slug"],
                        "status": "failed",
                        "fetched": 0,
                        "kept": 0,
                        "new": 0,
                        "closed": 0,
                        "error": str(exc),
                    }
                results[results_by_slug[company["slug"]]] = retry_result

        purged_count = 0
        if not args.dry_run:
            purged_count = purge_inactive_jobs(conn, retention_days=0)
            conn.commit()

    print(f"\n{'COMPANY':<14} {'STATUS':<10} {'RAW':>7} {'KEPT':>7} {'NEW':>6} {'CLOSED':>6}")
    print("-" * 55)
    for row in results:
        print(
            f"{row['slug']:<14} {row['status']:<10} "
            f"{row['fetched']:>7} {row['kept']:>7} {row['new']:>6} {row['closed']:>6}"
        )
        if row["error"]:
            print(f"  error: {row['error']}")
    if not args.dry_run:
        print(f"\nPurged inactive rows: {purged_count}")
        trigger_revalidate()

        failed_slugs = [row["slug"] for row in results if row["status"] == "failed"]
        if failed_slugs and len(failed_slugs) < len(results):
            print(f"Warning: Partial sync failures for: {', '.join(failed_slugs)}")
        elif results and len(failed_slugs) == len(results):
            print("Error: All enabled companies failed to sync.")
            sys.exit(1)


if __name__ == "__main__":
    main()
