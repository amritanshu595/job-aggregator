# AGENTS.md

## Architecture
- Monorepo with `scraper/` (Python 3.11, `httpx`, `psycopg`) and `web/` (Next.js App Router, TypeScript, Tailwind CSS) sharing a Neon PostgreSQL database.

## Sync & Data Rules
- Deduplicate jobs on `(company_id, external_id)`.
- Every sync run logs to `sync_runs` using a single `run_started_at` timestamp.
- Circuit breaker: abort DB writes if `fetched_count == 0` or if `fetched_count` drops more than 70% when the prior active count is greater than 10.
- Auto-expiration: increment `missed_runs` when `last_seen_at < run_started_at`; mark `is_active = FALSE` only when `missed_runs >= 2`.

## Adapter Rules
- Adapters inherit `BaseAdapter` and implement `fetch_jobs(config) -> list[NormalizedJob]`.
- Sleep 1-2s between paginated requests.
- Retry HTTP 429 and 5xx responses with exponential backoff.
- Store job metadata and direct `apply_url` only.

## Code Style
- Keep Python and TypeScript clean, minimal, and free of boilerplate abstractions.
