from datetime import datetime
from typing import Any

import psycopg
from psycopg.rows import dict_row

from scraper.models import NormalizedJob


def get_enabled_companies(conn: psycopg.Connection, slug: str | None = None) -> list[dict[str, Any]]:
    with conn.cursor(row_factory=dict_row) as cur:
        if slug:
            cur.execute(
                """
                SELECT id, slug, name, ats_type, careers_url, config
                FROM companies
                WHERE is_enabled = TRUE AND slug = %s
                ORDER BY id
                """,
                (slug,),
            )
        else:
            cur.execute(
                """
                SELECT id, slug, name, ats_type, careers_url, config
                FROM companies
                WHERE is_enabled = TRUE
                ORDER BY id
                """
            )
        return list(cur.fetchall())


def start_sync_run(conn: psycopg.Connection, company_id: int) -> tuple[int, datetime]:
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO sync_runs (company_id, started_at, status)
            VALUES (%s, NOW(), 'running')
            RETURNING id, started_at
            """,
            (company_id,),
        )
        run_id, run_started_at = cur.fetchone()
    conn.commit()
    return run_id, run_started_at


def get_last_successful_fetched_count(conn: psycopg.Connection, company_id: int) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT fetched_count
            FROM sync_runs
            WHERE company_id = %s AND status = 'success'
            ORDER BY started_at DESC, id DESC
            LIMIT 1
            """,
            (company_id,),
        )
        row = cur.fetchone()
        return int(row[0]) if row else 0


def upsert_jobs(
    conn: psycopg.Connection,
    company_id: int,
    jobs: list[NormalizedJob],
    run_started_at: datetime,
) -> int:
    if not jobs:
        return 0

    rows = [
        (
            company_id,
            job.external_id,
            job.title,
            job.department,
            job.locations,
            job.work_mode,
            job.apply_url,
            job.posted_at,
            job.experience_level,
            job.role_category,
            run_started_at,
            run_started_at,
        )
        for job in jobs
    ]

    sql = """
        INSERT INTO jobs (
            company_id,
            external_id,
            title,
            department,
            locations,
            work_mode,
            apply_url,
            posted_at,
            experience_level,
            role_category,
            first_seen_at,
            last_seen_at,
            closed_at,
            is_active,
            missed_runs
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NULL, TRUE, 0)
        ON CONFLICT (company_id, external_id) DO UPDATE SET
            title = EXCLUDED.title,
            department = EXCLUDED.department,
            locations = EXCLUDED.locations,
            work_mode = EXCLUDED.work_mode,
            apply_url = EXCLUDED.apply_url,
            posted_at = COALESCE(EXCLUDED.posted_at, jobs.posted_at),
            experience_level = EXCLUDED.experience_level,
            role_category = EXCLUDED.role_category,
            last_seen_at = EXCLUDED.last_seen_at,
            closed_at = NULL,
            is_active = TRUE,
            missed_runs = 0
        RETURNING (xmax = 0) AS inserted
    """

    new_count = 0
    with conn.cursor() as cur:
        cur.executemany(sql, rows, returning=True)
        while True:
            row = cur.fetchone()
            if row and row[0]:
                new_count += 1
            if not cur.nextset():
                break

    return new_count


def expire_missing_jobs(conn: psycopg.Connection, company_id: int, run_started_at: datetime) -> int:
    with conn.cursor() as cur:
        cur.execute(
            """
            DELETE FROM jobs
            WHERE company_id = %s
              AND is_active = TRUE
              AND last_seen_at < %s
              AND missed_runs + 1 >= 2
            """,
            (company_id, run_started_at),
        )
        closed_count = cur.rowcount or 0
        cur.execute(
            """
            UPDATE jobs
            SET missed_runs = missed_runs + 1
            WHERE company_id = %s
              AND is_active = TRUE
              AND last_seen_at < %s
            """,
            (company_id, run_started_at),
        )
        return closed_count


def purge_inactive_jobs(conn: psycopg.Connection, retention_days: int = 0) -> int:
    with conn.cursor() as cur:
        if retention_days <= 0:
            cur.execute("DELETE FROM jobs WHERE is_active = FALSE")
        else:
            cur.execute(
                """
                DELETE FROM jobs
                WHERE is_active = FALSE
                  AND closed_at < NOW() - make_interval(days => %s)
                """,
                (retention_days,),
            )
        return cur.rowcount or 0


def finish_sync_run(
    conn: psycopg.Connection,
    run_id: int,
    company_id: int,
    status: str,
    fetched_count: int,
    new_count: int,
    closed_count: int,
    error_message: str | None = None,
) -> None:
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE sync_runs
            SET
                finished_at = NOW(),
                status = %s,
                fetched_count = %s,
                new_count = %s,
                closed_count = %s,
                error_message = %s
            WHERE id = %s
            """,
            (status, fetched_count, new_count, closed_count, error_message, run_id),
        )
        if status == "success":
            cur.execute(
                "UPDATE companies SET last_synced_at = NOW() WHERE id = %s",
                (company_id,),
            )
    conn.commit()
