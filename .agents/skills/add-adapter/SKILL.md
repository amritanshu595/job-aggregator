---
name: add-adapter
description: Checklist and steps for adding a new company ATS adapter to scraper/adapters/ and enabling it in the database.
---

# Add a Company Adapter

Follow this checklist when adding a new ATS adapter in `scraper/`:

1. **Inherit `BaseAdapter`** (`scraper/adapters/base.py`) in a new file `scraper/adapters/<ats>.py` and implement `fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]`.
2. **Respect rate limits & retry transient errors**:
   - Call `self.get_json(...)` or `self.post_json(...)` so HTTP `429`, `5xx`, and transport errors retry with exponential backoff.
   - Call `self.polite_sleep()` (1–2s) between paginated requests.
   - Cap pagination safely via config (e.g., `max_pages`) when a global portal has thousands of roles.
3. **Normalize fields strictly**:
   - `external_id`: stable unique string per company (deduplicated on `(company_id, external_id)`).
   - `locations`: `list[str]` (empty list `[]` if missing).
   - `work_mode`: standardize to `"remote"`, `"hybrid"`, `"onsite"`, or `None`.
   - `apply_url`: full `https://` direct application URL.
   - `posted_at`: timezone-aware `datetime` (UTC), or `None` if only relative strings (e.g., `"Posted 5 Days Ago"`) are returned.
   - Store job metadata and `apply_url` only — no HTML descriptions.
4. **Register & configure**:
   - Add the adapter to `ADAPTERS` in `scraper/main.py`.
   - Update the company's `config` JSON and `is_enabled` flag in `db/seed.sql` and in the live `companies` table.
5. **Dry-run verify before live sync**:
   - Run `.venv\Scripts\python.exe -m scraper.main --dry-run --company <slug>`.
   - Confirm `fetched_count > 0` and sample jobs have valid titles, locations, and full `https://` `apply_url`s before running a live sync.
   - If an endpoint returns `404`/`403` or `0` jobs, inspect the live response and adjust the config or adapter first.
