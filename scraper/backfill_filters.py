import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

from scraper.filters import classify_job

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    load_dotenv(ROOT / ".env")
    database_url = os.environ["DATABASE_URL"]

    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT id, title, department, is_active FROM jobs")
            rows = cur.fetchall()

            keep_updates: list[tuple[str, str, int]] = []
            deactivate_updates: list[tuple[str, str, int]] = []

            for job_id, title, department, is_active in rows:
                exp_level, role_cat, should_keep = classify_job(title, department)
                if should_keep:
                    keep_updates.append((exp_level, role_cat, job_id))
                else:
                    deactivate_updates.append((exp_level, role_cat, job_id))

            if keep_updates:
                cur.executemany(
                    """
                    UPDATE jobs
                    SET experience_level = %s, role_category = %s
                    WHERE id = %s
                    """,
                    keep_updates,
                )
            if deactivate_updates:
                cur.executemany(
                    """
                    UPDATE jobs
                    SET experience_level = %s,
                        role_category = %s,
                        is_active = FALSE,
                        closed_at = COALESCE(closed_at, NOW())
                    WHERE id = %s
                    """,
                    deactivate_updates,
                )

            cur.execute(
                """
                SELECT experience_level, role_category, COUNT(*)
                FROM jobs
                WHERE is_active = TRUE
                GROUP BY experience_level, role_category
                ORDER BY 1, 2
                """
            )
            breakdown = cur.fetchall()
        conn.commit()

    print(f"Backfilled {len(rows)} jobs: kept={len(keep_updates)}, deactivated={len(deactivate_updates)}")
    print("Active breakdown (experience_level, role_category, count):")
    for row in breakdown:
        print(f"  {row[0]:<12} {row[1]:<8} {row[2]}")


if __name__ == "__main__":
    main()
