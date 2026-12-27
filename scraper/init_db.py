from pathlib import Path
import os

import psycopg
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent

MIGRATIONS = [
    """
    ALTER TABLE jobs
        ADD COLUMN IF NOT EXISTS experience_level TEXT NOT NULL DEFAULT 'unspecified'
    """,
    """
    ALTER TABLE jobs
        ADD COLUMN IF NOT EXISTS role_category TEXT NOT NULL DEFAULT 'other'
    """,
    """
    CREATE INDEX IF NOT EXISTS idx_jobs_exp_role
        ON jobs (experience_level, role_category)
        WHERE is_active = TRUE
    """,
]


def main() -> None:
    load_dotenv(ROOT / ".env")
    database_url = os.environ["DATABASE_URL"]

    schema_sql = (ROOT / "db" / "schema.sql").read_text(encoding="utf-8")
    seed_sql = (ROOT / "db" / "seed.sql").read_text(encoding="utf-8")

    with psycopg.connect(database_url) as conn:
        with conn.cursor() as cur:
            for statement in MIGRATIONS[:2]:
                cur.execute(statement)
            cur.execute(schema_sql)
            cur.execute(MIGRATIONS[2])
            cur.execute(seed_sql)
            cur.execute("SELECT COUNT(*) FROM companies")
            count = cur.fetchone()[0]
        conn.commit()

    print(f"Database initialized & migrated. companies count: {count}")


if __name__ == "__main__":
    main()
