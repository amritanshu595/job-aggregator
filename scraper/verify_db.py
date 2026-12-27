import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    load_dotenv(ROOT / ".env")
    database_url = os.environ["DATABASE_URL"]

    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            print("=== Active vs Total Jobs per Company ===")
            cur.execute(
                """
                SELECT
                    c.slug,
                    COUNT(j.id) FILTER (WHERE j.is_active) AS active_count,
                    COUNT(j.id) AS total_count,
                    COALESCE(MAX(j.missed_runs), 0) AS max_missed_runs
                FROM companies c
                LEFT JOIN jobs j ON j.company_id = c.id
                GROUP BY c.id, c.slug
                HAVING COUNT(j.id) > 0
                ORDER BY c.id
                """
            )
            for slug, active_count, total_count, max_missed in cur.fetchall():
                print(f"  {slug}: active={active_count}, total={total_count}, max_missed_runs={max_missed}")

            print("\n=== Duplicate (company_id, external_id) Rows ===")
            cur.execute(
                """
                SELECT company_id, external_id, COUNT(*)
                FROM jobs
                GROUP BY company_id, external_id
                HAVING COUNT(*) > 1
                """
            )
            dups = cur.fetchall()
            print(f"  duplicate groups: {len(dups)}")

            print("\n=== Latest 4 sync_runs ===")
            cur.execute(
                """
                SELECT company_id, status, fetched_count, new_count, closed_count, error_message
                FROM sync_runs
                ORDER BY id DESC
                LIMIT 4
                """
            )
            for row in cur.fetchall():
                print(
                    f"  company_id={row[0]}, status={row[1]}, fetched={row[2]}, "
                    f"new={row[3]}, closed={row[4]}, error={row[5]}"
                )

            print("\n=== 3 Sample Jobs ===")
            cur.execute(
                """
                SELECT title, locations, apply_url, missed_runs, (search_vector IS NOT NULL) AS has_search_vector
                FROM jobs
                ORDER BY id ASC
                LIMIT 3
                """
            )
            for title, locations, apply_url, missed_runs, has_sv in cur.fetchall():
                print(
                    f"  title={title!r}, locations={locations}, apply_url={apply_url}, "
                    f"missed_runs={missed_runs}, search_vector_non_null={has_sv}"
                )


if __name__ == "__main__":
    main()
