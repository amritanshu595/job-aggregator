# Job Aggregator — Architecture & Codebase Reference

## 1. Project Overview & Tech Stack

**Job Aggregator** is a monorepo that aggregates open technology roles—targeted at **0–2 years / fresher / entry-level** engineers across SWE, Data, ML/AI, and DevOps—directly from company career portals and Applicant Tracking System (ATS) APIs. It stores normalized job metadata and direct `apply_url` links only (no HTML job descriptions).

### Tech Stack

| Layer | Technology | Details |
| --- | --- | --- |
| **Ingestion / Scraper** | Python 3.11+ | `httpx`, `psycopg[binary]`, `python-dotenv`, `tenacity` (`scraper/requirements.txt`) |
| **Database** | Neon PostgreSQL | Shared PostgreSQL database (`db/schema.sql`, `db/seed.sql`) |
| **Web Frontend & API** | Next.js 16.5.3 (App Router) | React 19.3.1, TypeScript 5, Tailwind CSS 4.3.3 (`@tailwindcss/turbopack`), `pg` 8.23.1 (`web/package.json`) |
| **Deployment (Serving Plane)** | Vercel | Next.js App Router with CDN `Cache-Control`, ISR (`revalidate = 60` on `/status`), and authenticated `POST /api/revalidate` |
| **Scheduler** | GitHub Actions | `.github/workflows/sync-jobs.yml` (`cron: '0 */6 * * *'` + manual `workflow_dispatch` with optional `company` input) |
| **Autofill Companion** | Chrome Extension (MV3) | Zero-build vanilla HTML/CSS/JS (`extension/`); local `chrome.storage.local` profile + optional local Ollama (`qwen2.5:3b`) drafting |

---

## 2. System Architecture

The system follows a **two-plane decoupled architecture** paired with a **local-only Chrome extension companion**:

1. **Asynchronous Ingestion Plane (`scraper/`)**: Runs every 6 hours via GitHub Actions (`.github/workflows/sync-jobs.yml`) or manually via CLI (`python -m scraper.main`). It reads enabled companies from PostgreSQL, fetches job postings from external ATS endpoints through adapter subclasses of `BaseAdapter`, deduplicates and classifies roles using regex rules in `scraper/filters.py`, checks a raw-count circuit breaker, upserts kept roles, expires/purges missing jobs, records audit logs in `sync_runs`, and optionally triggers `POST /api/revalidate`.
2. **Read-Only Serving Plane (`web/`)**: A Next.js App Router application deployed on Vercel. It reads exclusively from PostgreSQL via a shared `pg.Pool` singleton (`web/src/lib/db.ts`). Public job browsing queries `GET /api/jobs` (cached at the CDN layer with `s-maxage=300, stale-while-revalidate=600`), `/status` is a Server Component reading `companies`, `jobs`, and `sync_runs` with `revalidate = 60`, and `POST /api/revalidate` performs secret-authenticated on-demand ISR invalidation for `/` and `/status`.
3. **Local-Only Autofill Companion (`extension/`)**: A zero-build Manifest V3 Chrome Extension (**JobPilot Autofill**) completely decoupled from the backend database. It stores the candidate's Master Profile and resume PDF locally in `chrome.storage.local`, autofills ATS forms with green/yellow visual review highlights (never auto-submitting), extracts/caches job role context (`jobTitle`, `companyName`, `jobDescription`), and optionally calls local Ollama (`127.0.0.1:11434`, `qwen2.5:3b`) to draft open-ended answers.

```mermaid
flowchart LR
    subgraph Ingestion ["Asynchronous Ingestion Plane"]
        GHA["GitHub Actions / CLI\n(cron 0 */6 * * *)"]
        Main["scraper/main.py\n(interleave_by_ats + sync_company)"]
        Adapters["scraper/adapters/*\n(BaseAdapter subclasses)"]
        Filters["scraper/filters.py\n(classify_job)"]
        DBPy["scraper/db.py\n(upsert / expire / purge / audit)"]
    end

    ATS["External Company ATS APIs\n(Greenhouse, Workday, Lever,\nOracle HCM, Eightfold, Phenom,\nSmartRecruiters, Amazon, Google, Atlassian)"]

    PG[("Neon PostgreSQL\ncompanies · jobs · sync_runs")]

    subgraph Serving ["Read-Only Serving Plane (Next.js on Vercel)"]
        API["GET /api/jobs\n(web/src/app/api/jobs/route.ts)\ns-maxage=300, SWR=600"]
        Reval["POST /api/revalidate\n(Bearer REVALIDATE_SECRET)"]
        Status["/status Server Component\n(revalidate = 60)"]
        UI["JobBoard + JobCard\n(URL-synced filters & search)"]
    end

    subgraph Extension ["Local-Only Companion (MV3 Chrome Extension)"]
        ExtUI["Popup / Options / Floating Pill\n(chrome.storage.local)"]
        ExtCS["Content Scripts\n(dom · jobContext · handlers · content)"]
        Ollama["Local Ollama\n(127.0.0.1:11434 · qwen2.5:3b)"]
    end

    User["End User Browser"]

    GHA --> Main
    Main -->|"1. Load enabled companies"| DBPy
    DBPy <--> PG
    Main -->|"2. Fetch & paginate"| Adapters
    Adapters <-->|"HTTPS + backoff"| ATS
    Main -->|"3. Dedupe + raw circuit breaker"| Main
    Main -->|"4. Classify 0–2 yrs & role"| Filters
    Main -->|"5. Upsert / expire / log sync_runs"| DBPy
    Main -->|"6. Optional cache refresh"| Reval
    Reval -->|"revalidatePath('/', '/status')"| Serving

    User -->|"Browse / filter / search"| UI
    UI -->|"Debounced fetch"| API
    API <-->|"Parameterized SQL + FTS"| PG
    User -->|"Check sync health"| Status
    Status <-->|"LATERAL latest sync_run"| PG
    User -->|"External apply_url"| ATS

    ExtUI <--> ExtCS
    ExtCS -->|"Autofill & highlight (no submit)"| ATS
    ExtCS -->|"Optional AI draft + JD context"| Ollama
```

---

## 3. Database Schema & Data Model

The schema is defined in [`db/schema.sql`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/db/schema.sql) and initialized/migrated by [`scraper/init_db.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/init_db.py).

### Table: `companies`

Stores each tracked company, its ATS adapter identifier, and adapter-specific configuration.

| Column | Type | Constraints / Default | Purpose |
| --- | --- | --- | --- |
| `id` | `SERIAL` | `PRIMARY KEY` | Internal surrogate ID |
| `slug` | `TEXT` | `NOT NULL UNIQUE` | URL/CLI identifier (e.g., `amazon`, `visa`) |
| `name` | `TEXT` | `NOT NULL` | Display name shown in UI badges |
| `ats_type` | `TEXT` | `NOT NULL` | Key into `ADAPTERS` in `scraper/main.py` |
| `careers_url` | `TEXT` | `NOT NULL` | Public careers page URL |
| `config` | `JSONB` | `NOT NULL DEFAULT '{}'::jsonb` | Adapter configuration (`max_pages`, `search_text`, `tenant`, etc.) |
| `is_enabled` | `BOOLEAN` | `NOT NULL DEFAULT FALSE` | Controls whether `get_enabled_companies()` includes this row |
| `last_synced_at` | `TIMESTAMPTZ` | nullable | Updated on `status = 'success'` in `finish_sync_run()` |

### Table: `jobs`

Stores normalized metadata for active (and temporarily inactive) roles.

| Column | Type | Constraints / Default | Purpose |
| --- | --- | --- | --- |
| `id` | `BIGSERIAL` | `PRIMARY KEY` | Internal surrogate ID |
| `company_id` | `INTEGER` | `NOT NULL REFERENCES companies(id) ON DELETE CASCADE` | Owning company |
| `external_id` | `TEXT` | `NOT NULL` | ATS-provided stable job/requisition ID |
| `title` | `TEXT` | `NOT NULL` | Job title |
| `department` | `TEXT` | nullable | Department / category / job family |
| `locations` | `TEXT[]` | `NOT NULL DEFAULT '{}'::text[]` | Array of normalized location strings |
| `work_mode` | `TEXT` | nullable | Standardized to `remote`, `hybrid`, `onsite`, or `NULL` |
| `apply_url` | `TEXT` | `NOT NULL` | Direct `https://` application URL |
| `posted_at` | `TIMESTAMPTZ` | nullable | Source posting timestamp (UTC), or `NULL` if unavailable |
| `first_seen_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | First sync timestamp when the job was ingested |
| `last_seen_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Most recent `run_started_at` when the job was seen |
| `closed_at` | `TIMESTAMPTZ` | nullable | Timestamp when marked inactive (used by backfill/retention) |
| `is_active` | `BOOLEAN` | `NOT NULL DEFAULT TRUE` | Active visibility flag |
| `missed_runs` | `INTEGER` | `NOT NULL DEFAULT 0` | Consecutive successful syncs where the job was absent |
| `experience_level` | `TEXT` | `NOT NULL DEFAULT 'unspecified'` | Classified by `filters.py`: `fresher`, `unspecified`, or `senior` |
| `role_category` | `TEXT` | `NOT NULL DEFAULT 'other'` | Classified by `filters.py`: `swe`, `data`, `ml`, `devops`, or `other` |
| `search_vector` | `TSVECTOR` | `GENERATED ALWAYS AS (to_tsvector('english', coalesce(title, '') \|\| ' ' \|\| coalesce(department, ''))) STORED` | Stored full-text search vector over `title` and `department` |

**Unique constraint:** `UNIQUE (company_id, external_id)` enforces per-company deduplication and enables idempotent `INSERT ... ON CONFLICT DO UPDATE` upserts.

### Table: `sync_runs`

Audit log capturing every ingestion attempt per company.

| Column | Type | Constraints / Default | Purpose |
| --- | --- | --- | --- |
| `id` | `BIGSERIAL` | `PRIMARY KEY` | Internal surrogate ID |
| `company_id` | `INTEGER` | `NOT NULL REFERENCES companies(id) ON DELETE CASCADE` | Synced company |
| `started_at` | `TIMESTAMPTZ` | `NOT NULL` | Single DB-generated `run_started_at` timestamp for the run |
| `finished_at` | `TIMESTAMPTZ` | nullable | Set when `finish_sync_run()` completes |
| `status` | `TEXT` | `NOT NULL` | `running`, `success`, `aborted`, or `failed` |
| `fetched_count` | `INTEGER` | `NOT NULL DEFAULT 0` | Raw deduplicated jobs fetched before filtering |
| `new_count` | `INTEGER` | `NOT NULL DEFAULT 0` | Newly inserted rows (`RETURNING (xmax = 0)`) |
| `closed_count` | `INTEGER` | `NOT NULL DEFAULT 0` | Rows deleted by 2-strike expiration |
| `error_message` | `TEXT` | nullable | Failure or circuit-breaker message |

### Indexes

| Index | Table | Definition | Type |
| --- | --- | --- | --- |
| `idx_jobs_active_first_seen` | `jobs` | `(first_seen_at DESC) WHERE is_active = TRUE` | Partial B-tree |
| `idx_jobs_active_company_last_seen` | `jobs` | `(company_id, last_seen_at) WHERE is_active = TRUE` | Partial B-tree |
| `idx_jobs_locations_gin` | `jobs` | `USING GIN (locations)` | GIN array index |
| `idx_jobs_search_vector_gin` | `jobs` | `USING GIN (search_vector)` | GIN full-text index |
| `idx_jobs_exp_role` | `jobs` | `(experience_level, role_category) WHERE is_active = TRUE` | Partial composite B-tree |

### Key Design Decisions

- **Idempotent upserts:** `upsert_jobs()` conflicts on `(company_id, external_id)`, refreshes metadata and `last_seen_at`, preserves an existing non-null `posted_at` via `COALESCE(EXCLUDED.posted_at, jobs.posted_at)`, resets `missed_runs = 0` and `is_active = TRUE`, and counts true inserts via `RETURNING (xmax = 0)`.
- **Why `first_seen_at` supplements nullable `posted_at`:** Several ATS endpoints (e.g., Workday, Atlassian HTML) do not expose an exact posting date—only relative strings or nothing at all. Both the API sort (`ORDER BY COALESCE(j.posted_at, j.first_seen_at) DESC, j.id DESC`) and `JobCard` display (`"Posted"` vs. `"Seen"`) fall back to `first_seen_at`.
- **Why sequence IDs have gaps:** PostgreSQL `SERIAL`/`BIGSERIAL` sequences do not roll back on failed/aborted transactions, `ON CONFLICT DO UPDATE` still allocates a sequence value before hitting the conflict check, and expired/inactive rows are deleted (`DELETE FROM jobs`). Gaps in `jobs.id` are therefore normal and expected.

---

## 4. Complete End-to-End Workflows

### Workflow 1 — Automated Ingestion & Sync Lifecycle

Target schedule: GitHub Actions cron `0 */6 * * *` *(workflow file not yet added)* or manual CLI invocation `python -m scraper.main`.

1. **Load environment & enabled companies:** `main()` loads `.env` via `load_dotenv(ROOT / ".env")`, reads `DATABASE_URL`, and queries `get_enabled_companies(conn, slug=args.company)`.
2. **`ats_type` interleaving:** `interleave_by_ats()` groups companies by `ats_type`, sorts buckets largest-first, and emits them round-robin so same-ATS portals (especially the 5 Workday companies) never run back-to-back, reducing HTTP `429` rate-limiting risk.
3. **Start audit record:** `start_sync_run()` inserts a `sync_runs` row with `status = 'running'` and returns `(run_id, run_started_at)` using a single database `NOW()` timestamp.
4. **Adapter fetch with pagination & retries:** The adapter subclass inherits `BaseAdapter` (`get_json`, `get_text`, `post_json`), which retries HTTP `429`, `5xx`, and `httpx.TransportError` up to 4 attempts with exponential backoff (`wait_exponential(multiplier=1, min=1, max=16)`). Paginated adapters pause between pages (`polite_sleep()` = 1–2s random jitter, or `delay_seconds` in `WorkdayAdapter`, defaulting to `3.0s`).
5. **In-memory deduplication:** `dedupe_jobs()` deduplicates fetched `NormalizedJob` items by `external_id` (keeping first occurrence).
6. **Raw-count circuit breaker:** Checked **before** role/experience filtering against `get_last_successful_fetched_count(conn, company_id)`:
   - Aborts DB writes (`status = 'aborted'`) if `raw_fetched == 0`.
   - Aborts DB writes (`status = 'aborted'`) if `prior_fetched > 10` and `raw_fetched < prior_fetched * 0.3` (greater than 70% drop).
7. **Regex role & experience classification (`scraper/filters.py`):** `classify_and_filter_jobs()` runs `classify_job(job.title, job.department)` to tag `role_category` (`ml` → `data` → `devops` → `swe` → `other`, falling back to `department` if title doesn't match) and `experience_level` (`senior` checked before `fresher`, else `unspecified`). Unless `--no-filter` is passed, only jobs with `role_category != "other"` and `experience_level in ("fresher", "unspecified")` are kept.
8. **Batch upsert:** `upsert_jobs()` executes a single `executemany(..., returning=True)` upsert with `last_seen_at = run_started_at` and counts new inserts via `xmax = 0`.
9. **2-strike expiration & cleanup:**
   - `expire_missing_jobs()` deletes active rows for that company where `last_seen_at < run_started_at AND missed_runs + 1 >= 2`, then increments `missed_runs` on remaining active rows where `last_seen_at < run_started_at`. *(Note: the current implementation hard-deletes on the second missed run rather than leaving `is_active = FALSE` rows; `AGENTS.md` describes the conceptual soft-expiration rule.)*
   - At the end of a non-dry-run execution, `purge_inactive_jobs(conn, retention_days=0)` deletes any rows where `is_active = FALSE` (such as rows deactivated by `backfill_filters.py`).
10. **Finish audit record:** `finish_sync_run()` updates `sync_runs` with `finished_at`, `status`, `fetched_count` (raw), `new_count`, `closed_count`, and `error_message`; on `status == 'success'`, it also updates `companies.last_synced_at = NOW()`.
11. **On-demand cache refresh & exit code:** After a live run (not `--dry-run`), `trigger_revalidate()` checks `REVALIDATE_URL` and `REVALIDATE_SECRET`; if both are set, it sends `POST <REVALIDATE_URL>` with `Authorization: Bearer <REVALIDATE_SECRET>` (15s timeout) and logs a warning without failing the run if the request errors. Finally, `main()` logs any partial failures and exits `0` as long as at least one company did not fail; it exits `1` only when **all** enabled companies fail.

```mermaid
flowchart TD
    Start["Start sync\n(python -m scraper.main)"] --> Load["Load enabled companies\nfrom PostgreSQL"]
    Load --> Interleave["interleave_by_ats()\n(round-robin to avoid Workday 429s)"]
    Interleave --> StartRun["start_sync_run()\nInsert sync_runs (running)"]
    StartRun --> Fetch["Adapter.fetch_jobs(config)\nPaginate + polite_sleep + retry 429/5xx"]
    Fetch --> Dedupe["dedupe_jobs()\nUnique by external_id"]
    Dedupe --> CB{"Circuit breaker\nraw == 0 OR (>70% drop\nwhen prior > 10)?"}
    CB -->|Yes| Abort["finish_sync_run('aborted')\nSkip DB writes"]
    CB -->|No| Filter["classify_and_filter_jobs()\nscraper/filters.py"]
    Filter --> Upsert["upsert_jobs()\nON CONFLICT DO UPDATE\n(xmax = 0 -> new_count)"]
    Upsert --> Expire["expire_missing_jobs()\n2-strike delete & missed_runs++"]
    Expire --> Commit["Commit & finish_sync_run('success')\nUpdate companies.last_synced_at"]
    Commit --> Purge["purge_inactive_jobs(retention_days=0)\nDelete is_active = FALSE rows"]
    Purge --> Reval["trigger_revalidate()\nPOST /api/revalidate (best-effort)"]
    Reval --> Exit{"All companies\nfailed?"}
    Exit -->|Yes| Exit1["Exit 1"]
    Exit -->|No| Exit0["Log partial failures & Exit 0"]
```

---

### Workflow 2 — Website Browsing, Filtering & Search

1. **Initial page load:** `web/src/app/page.tsx` renders `<JobBoard />` inside a `<Suspense>` boundary with pulse skeleton fallbacks.
2. **URL-synced filter state:** `JobBoard.tsx` reads `q`, `company`, `location`, `work_mode`, `role`, `experience` (defaulting to `fresher,unspecified`), and `page` from `useSearchParams()`. Filter changes call `router.replace()` without scrolling, keeping every view shareable and bookmarkable.
3. **Debounced search:** Typing into the search input updates local state immediately and debounces syncing `q` to the URL by `300ms`.
4. **API query with abort control:** Whenever URL query params change, `JobBoard.tsx` aborts any in-flight request via `AbortController` and fetches `/api/jobs?...&limit=25`. (When `experience=all`, the `experience` param is omitted from the API request.)
5. **Parameterized PostgreSQL query (`web/src/app/api/jobs/route.ts`):** Builds parameterized `$N` predicates:
   - Always enforces `j.is_active = TRUE`.
   - `q`: `(j.search_vector @@ plainto_tsquery('english', $1) OR j.title ILIKE $2)`.
   - `company`, `experience`, `role`: CSV lists matched via `ANY($N::text[])`.
   - `location`: `EXISTS (SELECT 1 FROM unnest(j.locations) loc WHERE loc ILIKE $N)`.
   - `work_mode`: case-insensitive match via `LOWER(COALESCE(j.work_mode, '')) = LOWER($N)`.
   - Runs 6 queries in parallel via `Promise.all`: total count, paginated jobs (`LIMIT` capped at `50`), enabled company facet counts, top 40 unnested location facets, experience-level facet counts, and role-category facet counts.
   - Sorts by `COALESCE(j.posted_at, j.first_seen_at) DESC, j.id DESC`.
6. **CDN caching:** Returns JSON with `Cache-Control: public, s-maxage=300, stale-while-revalidate=600`.
7. **External application link:** `JobCard.tsx` renders metadata badges (company, experience, role, department, work mode, relative date, up to 4 locations) and an external `Apply` link pointing directly to `job.apply_url` with `target="_blank" rel="noopener noreferrer"`.
8. **Sync health page (`/status`):** `web/src/app/status/page.tsx` is a Server Component (`export const revalidate = 60`) that queries `companies` joined with active job counts and each company's latest `sync_runs` row via `LEFT JOIN LATERAL (... ORDER BY started_at DESC, id DESC LIMIT 1)`. Timestamps are formatted in `Asia/Kolkata` (`en-IN`).

---

### Workflow 3 — JobPilot Autofill Extension & Local Ollama Drafting

`extension/` is a standalone, zero-build Manifest V3 Chrome Extension designed for human-in-the-loop autofill on supported ATS portals (`myworkdayjobs.com`, `greenhouse.io`, `jobs.lever.co`, `jobs.smartrecruiters.com`, `apply.careers.microsoft.com`, `careers.cisco.com`) and arbitrary pages via programmatic popup injection (`chrome.scripting`). It **never auto-submits** any form.

1. **Master Profile setup (`options/`):** The user fills out personal info, education, screening preferences, skills, a 3–5 line bio summary, optional Ollama settings (`enabled`, `ollamaUrl`, `model` defaulting to `qwen2.5:3b`), and an optional resume PDF (max **4 MB**, stored as base64). Everything persists locally in `chrome.storage.local` under `jobpilot_profile` and supports JSON export/import.
2. **Script injection order:** Both `manifest.json` (`content_scripts`) and `popup/popup.js` (`ensureInjected`) inject `content/content.css` and execute scripts strictly in order: `content/dom.js` → `content/jobContext.js` → `content/handlers.js` → `content/content.js`.
3. **Autofill & visual review (`handlers.js` + `dom.js`):** Clicking **Autofill** runs ATS-specific handlers first (Greenhouse, Lever, Workday), then generic label/placeholder/name regex rules (`GENERIC_RULES`).
   - Uses React/framework-compatible native value setters (`HTMLInputElement`/`HTMLTextAreaElement`/`HTMLSelectElement` prototype descriptors) and dispatches `input`, `change`, and `blur` events.
   - Attaches the stored resume PDF via `DataTransfer` onto empty `<input type="file">` fields.
   - Marks matched, previously empty fields **green** (`.jp-filled`). Pre-filled fields are never overwritten.
   - Marks unmatched required fields, custom Workday listboxes (`button[aria-haspopup="listbox"]`), and empty `<textarea>` elements **yellow** (`.jp-review`), and attaches a **Draft with AI** button below each empty textarea. Interacting with/blurring a yellow field clears its warning highlight.
4. **Role context extraction & multi-step persistence (`jobContext.js`):** When the widget mounts, autofills, or drafts an AI answer, `extractJobContext({ manualJd })` returns `{ jobTitle, companyName, jobDescription, source }`:
   - Priority chain: **manual Paste JD** → **JSON-LD (`JobPosting`)** → **ATS selectors** (Greenhouse, Lever excluding `#application-form`, Workday) → **generic fallback** (first visible `h1`/`document.title`, `og:site_name`/hostname, largest main/article/description container excluding `<form>`, `<nav>`, `<header>`, `<footer>`).
   - Strips scripts, styles, excess whitespace, and EEO/E-Verify/privacy boilerplate footers; truncates cleanly at sentence/word boundaries to **1,800 characters max**.
   - Caches extracted JDs (> 120 chars) in `chrome.storage.local` under `jobpilot_jd_cache:<hostname>` with a **2-hour TTL** so multi-step portals (e.g., Workday) retain role context on later form pages where the JD is hidden.
   - The floating pill shows a compact role-context line (`Role: <title> · JD detected` / `Cached JD` / `Manual JD` / `Title only`) and a collapsible **Paste JD** drawer for manual per-page overrides.
5. **Local AI drafting (`background.js`):** Clicking **Draft with AI** (single textarea) or **Draft AI** (all empty yellow textareas) sends `DRAFT_ANSWER` with `question`, `pageTitle`, `hostname`, `maxLength`, `profile`, and `jobContext` to the MV3 service worker.
   - `background.js` builds a prompt with clearly labeled `CANDIDATE PROFILE` and `TARGET ROLE` sections and calls `POST <ollamaUrl>/api/chat` (`stream: false`, `temperature: 0.4`, 45s timeout).
   - The system prompt instructs the model to write plain-text, first-person, 2–4 sentence answers highlighting real matching skills/projects from `CANDIDATE PROFILE` while strictly forbidding invented skills or experience from the job description.
   - Drafted text is inserted using `setNativeValue()` and **remains highlighted yellow** (`AI Draft · Review`) for human review.

---

### Workflow 4 — Extending the System

To add a new company or ATS adapter, follow the checklist in [`.agents/skills/add-adapter/SKILL.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/.agents/skills/add-adapter/SKILL.md):

1. Create `scraper/adapters/<ats>.py` inheriting `BaseAdapter` and implement `fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]`.
2. Reuse `self.get_json(...)`, `self.get_text(...)`, or `self.post_json(...)` for automatic retries on HTTP `429`/`5xx`, and call `self.polite_sleep()` between paginated requests. Cap pagination with `max_pages`.
3. Normalize all fields (`external_id`, `locations: list[str]`, `work_mode` in `remote`/`hybrid`/`onsite`/`None`, full `https://` `apply_url`, UTC `posted_at` or `None`). Do **not** store HTML descriptions.
4. Register the adapter class in `ADAPTERS` in [`scraper/main.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/main.py), and add/enable the company row in [`db/seed.sql`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/db/seed.sql) and the live `companies` table.
5. Verify with `--dry-run --company <slug>` before running a live sync.

---

## 5. Active Companies & ATS Matrix

All 14 companies in [`db/seed.sql`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/db/seed.sql) are currently enabled (`is_enabled = TRUE`):

| Company | Slug | `ats_type` | Adapter File | Key Config / Pagination / Rate-Limit Notes |
| --- | --- | --- | --- | --- |
| InMobi | `inmobi` | `greenhouse` | `scraper/adapters/greenhouse.py` | `board_token: "inmobi"`. Single GET to Greenhouse boards API; no pagination. |
| Amazon | `amazon` | `amazon_custom` | `scraper/adapters/amazon.py` | `country: "IND"`. `RESULT_LIMIT = 100`, `MAX_OFFSET = 10000`, `polite_sleep()` between pages. |
| Google | `google` | `google_custom` | `scraper/adapters/google.py` | `location: "India"`, `max_pages: 15`. Parses `AF_initDataCallback` `ds:1` JSON from HTML; `polite_sleep()` between pages. |
| Visa | `visa` | `workday` | `scraper/adapters/workday.py` | `tenant: "visa"`, `wd_instance: "wd5"`, `site: "Visa"`, `max_pages: 15`, `delay_seconds: 3.0`. `PAGE_LIMIT = 20`. |
| Microsoft | `microsoft` | `eightfold` | `scraper/adapters/eightfold.py` | `domain: "microsoft.com"`, `location: "India"`, `max_pages: 30`. `PAGE_SIZE = 10`, `polite_sleep()` between pages. |
| BNY | `bny` | `oracle_hcm` | `scraper/adapters/oracle_hcm.py` | `base_url: "https://eofe.fa.us2.oraclecloud.com"`, `site_number: "CX_1001"`, `max_pages: 20`. `PAGE_LIMIT = 25`, `polite_sleep()`. |
| Atlassian | `atlassian` | `icims` | `scraper/adapters/atlassian.py` | `url: "https://www.atlassian.com/company/careers/all-jobs"`. Single HTML GET parsed with regex; `posted_at = None`. |
| Samsung | `samsung` | `workday` | `scraper/adapters/workday.py` | `tenant: "sec"`, `wd_instance: "wd3"`, `site: "Samsung_Jobs"`, `max_pages: 15`, `delay_seconds: 3.0`. `PAGE_LIMIT = 20`. |
| NoBroker | `nobroker` | `smartrecruiters` | `scraper/adapters/smartrecruiters.py` | `company_id: "NoBroker"`, `max_pages: 20`. `PAGE_LIMIT = 100`, `polite_sleep()` between pages. |
| Mastercard | `mastercard` | `workday` | `scraper/adapters/workday.py` | `tenant: "mastercard"`, `wd_instance: "wd1"`, `site: "CorporateCareers"`, `search_text: "India"`, `max_pages: 10`, `delay_seconds: 3.0`. |
| Walmart | `walmart` | `workday` | `scraper/adapters/workday.py` | `tenant: "walmart"`, `wd_instance: "wd504"`, `site: "WalmartExternal"`, `search_text: "Bengaluru"`, `max_pages: 10`, `delay_seconds: 3.0`. |
| Adobe | `adobe` | `workday` | `scraper/adapters/workday.py` | `tenant: "adobe"`, `wd_instance: "wd5"`, `site: "external_experienced"`, `search_text: "India"`, `max_pages: 10`, `delay_seconds: 3.0`. |
| Cisco | `cisco` | `phenom` | `scraper/adapters/phenom.py` | `base_url: "https://careers.cisco.com"`, `selected_fields: {"country": ["India"]}`, `max_pages: 10`. `PAGE_SIZE = 50`, `polite_sleep()`. |
| Meesho | `meesho` | `lever` | `scraper/adapters/lever.py` | `company_id: "meesho"`. Single GET to Lever v0 postings API (`mode=json`); no pagination. |

---

## 6. Complete File-by-File Reference

### Root

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`AGENTS.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/AGENTS.md) | Repository engineering rules | Architecture, sync/data rules, circuit breaker, adapter rules, code style | Governs conventions across `scraper/` and `web/` |
| [`ARCHITECTURE.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/ARCHITECTURE.md) | System architecture & codebase reference | Diagrams, schema, workflows, ATS matrix, file reference, ops guide | Linked from `README.md` |
| [`README.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/README.md) | Project overview & quick start | High-level summary, quick start commands, link to `ARCHITECTURE.md` | Entry point for contributors |
| [`.gitignore`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/.gitignore) | Git ignore rules | Ignores `.env`, `.env.local`, `web/.env.local`, `__pycache__/`, `.venv/`, `node_modules/`, `web/node_modules/`, `.next/`, `web/.next/`, `*.pyc`, `extension/**/*.pdf`, `extension/**/*profile*.json`, `extension/**/*export*.json` (keeping `!extension/manifest.json`) | Prevents secrets, build artifacts, and personal exports from being committed |

### `.github/workflows/`

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`.github/workflows/sync-jobs.yml`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/.github/workflows/sync-jobs.yml) | Scheduled & manual job sync CI workflow | `cron: '0 */6 * * *'` and `workflow_dispatch` (`company` input); Python 3.11 with pip cache on `scraper/requirements.txt`; runs `python -m scraper.main` with `DATABASE_URL`, `REVALIDATE_URL`, `REVALIDATE_SECRET` | Automates ingestion and triggers `POST /api/revalidate` |

### `.agents/`

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`.agents/skills/add-adapter/SKILL.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/.agents/skills/add-adapter/SKILL.md) | Skill checklist for adding ATS adapters | 5-step guide covering `BaseAdapter`, rate limits, field normalization, registration, and dry-run verification | References `scraper/adapters/base.py`, `scraper/main.py`, `db/seed.sql` |

### `db/`

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`db/schema.sql`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/db/schema.sql) | PostgreSQL DDL schema | `companies`, `jobs` (with `search_vector` and `UNIQUE(company_id, external_id)`), `sync_runs`, 5 indexes | Executed by `scraper/init_db.py`; queried by `scraper/db.py` and `web/` |
| [`db/seed.sql`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/db/seed.sql) | Idempotent company seed data | `INSERT INTO companies ... ON CONFLICT (slug) DO NOTHING` for 14 enabled companies | Executed by `scraper/init_db.py` |

### `scraper/`

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`scraper/__init__.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/__init__.py) | Package marker | Empty file | Enables `python -m scraper.*` imports |
| [`scraper/requirements.txt`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/requirements.txt) | Python dependencies | `httpx`, `psycopg[binary]`, `python-dotenv`, `tenacity` | Installed into `.venv/` |
| [`scraper/models.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/models.py) | Shared job data model | `@dataclass(slots=True) NormalizedJob` | Returned by all adapters; consumed by `main.py` and `db.py` |
| [`scraper/filters.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/filters.py) | Role & experience classifier | `_ROLE_PATTERNS`, `_SENIOR_RE`, `_FRESHER_RE`, `_match_role()`, `classify_job()` | Called by `main.py`, `backfill_filters.py`, and `test_filters.py` |
| [`scraper/db.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/db.py) | Database operations for sync | `get_enabled_companies()`, `start_sync_run()`, `get_last_successful_fetched_count()`, `upsert_jobs()`, `expire_missing_jobs()`, `purge_inactive_jobs()`, `finish_sync_run()` | Uses `psycopg` and `NormalizedJob`; called by `main.py` |
| [`scraper/main.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/main.py) | Sync CLI entrypoint & orchestrator | `ADAPTERS`, `dedupe_jobs()`, `classify_and_filter_jobs()`, `interleave_by_ats()`, `parse_args()`, `sync_company()`, `trigger_revalidate()`, `main()` | Coordinates all adapters, `filters.py`, `db.py`, best-effort revalidate POST, and exit code handling |
| [`scraper/init_db.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/init_db.py) | Schema init, migrations & seeding | `MIGRATIONS`, `main()` | Runs `db/schema.sql`, idempotent `ALTER TABLE`/`CREATE INDEX`, and `db/seed.sql` |
| [`scraper/backfill_filters.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/backfill_filters.py) | One-off reclassification script | `main()` — reclassifies existing `jobs` rows and marks non-matching rows `is_active = FALSE` | Uses `classify_job()` from `scraper/filters.py` |
| [`scraper/verify_db.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/verify_db.py) | DB sanity-check script | `main()` — prints active vs. total counts, duplicate check, latest 4 `sync_runs`, 3 sample jobs | Queries `companies`, `jobs`, `sync_runs` directly |
| [`scraper/test_filters.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/test_filters.py) | Unit tests for classifier | `TestClassifyJob.test_titles()` (35 parametrized subtest cases) | Tests `scraper.filters.classify_job` |

### `scraper/adapters/`

| Path | Purpose | Key Class & Functions | Endpoint / Notes |
| --- | --- | --- | --- |
| [`scraper/adapters/__init__.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/__init__.py) | Package marker | Empty file | Enables `scraper.adapters.*` imports |
| [`scraper/adapters/base.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/base.py) | Abstract base adapter | `RetryableHTTPError`, `BaseAdapter` (`polite_sleep()`, `get_json()`, `get_text()`, `post_json()`, `fetch_jobs()`) | Shared `httpx.Client`, 4-attempt exponential backoff (1–16s) on `429`/`5xx`/transport errors |
| [`scraper/adapters/amazon.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/amazon.py) | Amazon Jobs adapter | `AmazonAdapter`, `_parse_posted_date()` | `GET https://www.amazon.jobs/en/search.json`, limit 100, max offset 10000 |
| [`scraper/adapters/atlassian.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/atlassian.py) | Atlassian careers adapter (`icims` key) | `AtlassianAdapter`, `_clean_text()`, `_infer_work_mode()` | `GET` HTML regex scrape of `atlassian.com/company/careers/all-jobs` |
| [`scraper/adapters/eightfold.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/eightfold.py) | Eightfold PCSX adapter (Microsoft) | `EightfoldAdapter`, `_parse_epoch()`, `_normalize_work_mode()` | `GET {base_url}/api/pcsx/search`, page size 10 |
| [`scraper/adapters/google.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/google.py) | Google Careers adapter | `GoogleAdapter`, `_parse_epoch_pair()`, `_extract_locations()` | `GET` HTML, extracts `AF_initDataCallback` `ds:1` JSON array |
| [`scraper/adapters/greenhouse.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/greenhouse.py) | Greenhouse boards adapter (InMobi) | `GreenhouseAdapter`, `_parse_iso()` | `GET https://boards-api.greenhouse.io/v1/boards/{token}/jobs` |
| [`scraper/adapters/lever.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/lever.py) | Lever postings adapter (Meesho) | `LeverAdapter`, `_parse_ms_epoch()`, `_normalize_work_mode()` | `GET https://api.lever.co/v0/postings/{company_id}?mode=json` |
| [`scraper/adapters/oracle_hcm.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/oracle_hcm.py) | Oracle Cloud HCM adapter (BNY) | `OracleHCMAdapter`, `_parse_date()`, `_normalize_work_mode()` | `GET {base_url}/hcmRestApi/resources/latest/recruitingCEJobRequisitions`, page limit 25 |
| [`scraper/adapters/phenom.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/phenom.py) | Phenom widgets adapter (Cisco) | `PhenomAdapter`, `_parse_iso()`, `_normalize_work_mode()` | `POST {base_url}/widgets` (`ddoKey: "refineSearch"`), page size 50 |
| [`scraper/adapters/smartrecruiters.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/smartrecruiters.py) | SmartRecruiters adapter (NoBroker) | `SmartRecruitersAdapter`, `_parse_iso()`, `_normalize_work_mode()` | `GET https://api.smartrecruiters.com/v1/companies/{id}/postings`, limit 100 |
| [`scraper/adapters/workday.py`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/scraper/adapters/workday.py) | Workday CXS adapter (5 companies) | `WorkdayAdapter`, `_normalize_work_mode()` | `POST {host}/wday/cxs/{tenant}/{site}/jobs`, limit 20, `delay_seconds` default `3.0` |

### `web/` (Config & Docs)

| Path | Purpose | Key Contents | Interactions |
| --- | --- | --- | --- |
| [`web/package.json`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/package.json) | Node dependencies & scripts | `dev`, `build`, `start`, `lint`; Next.js 16.5.3, React 19.3.1, `pg`, Tailwind 4.3.3 | Drives Next.js build and lint |
| [`web/package-lock.json`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/package-lock.json) | Dependency lockfile | Locked npm dependency tree | Used by `npm ci` / `npm install` |
| [`web/next.config.ts`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/next.config.ts) | Next.js configuration | Turbopack CSS loader rule for `@tailwindcss/turbopack` | Read by `next dev`/`build` |
| [`web/tsconfig.json`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/tsconfig.json) | TypeScript compiler config | `strict: true`, path alias `@/*` → `./src/*` | Used by `tsc` and Next.js |
| [`web/eslint.config.mjs`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/eslint.config.mjs) | ESLint flat config | Extends `next/core-web-vitals` and `next/typescript` | Used by `npm run lint` |
| [`web/.gitignore`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/.gitignore) | Web ignore rules | Ignores `node_modules`, `.next`, `.env*`, `.vercel`, `*.tsbuildinfo` | Scoped to `web/` |
| [`web/AGENTS.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/AGENTS.md) | Next.js auto-generated agent notice | Points agents to bundled Next.js docs in `node_modules/next/dist/docs/` | Auto-maintained by `next dev` |
| [`web/README.md`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/README.md) | Default Next.js starter README | Standard `create-next-app` instructions | Boilerplate for `web/` |
| `web/next-env.d.ts` | Next.js TS ambient types | Auto-generated type references | Ignored by git |
| `web/tsconfig.tsbuildinfo` | TS incremental build cache | Generated compiler cache | Ignored by git |
| `web/public/*.svg` | Default Next.js SVG assets | `file.svg`, `globe.svg`, `next.svg`, `vercel.svg`, `window.svg` | Static assets |

### `web/src/lib/`

| Path | Purpose | Key Types & Functions | Interactions |
| --- | --- | --- | --- |
| [`web/src/lib/db.ts`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/lib/db.ts) | Singleton PostgreSQL pool & types | `JobItem`, `FacetCount`, `CompanySummary`, `CompanyStatus`, `getPool()`, `db.query()` | Reads `process.env.DATABASE_URL`; used by `/api/jobs`, `/status`, and UI components |

### `web/src/app/`

| Path | Purpose | Key Exports / Queries | Interactions |
| --- | --- | --- | --- |
| [`web/src/app/layout.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/layout.tsx) | Root App Router layout | `metadata`, `THEME_INIT_SCRIPT`, `RootLayout` (loads Geist fonts, renders `<Navbar />`) | Wraps `/` and `/status` |
| [`web/src/app/globals.css`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/globals.css) | Global Tailwind CSS | `@custom-variant dark`, CSS variables, `@theme inline` | Imported by `layout.tsx` |
| [`web/src/app/page.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/page.tsx) | Home page (`/`) | `HomePage` wrapping `<JobBoard />` in `<Suspense>` | Entry page for job browsing |
| [`web/src/app/status/page.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/status/page.tsx) | Scraper status page (`/status`) | `revalidate = 60`, `getCompanyStatuses()`, `formatDateTime()`, `statusBadgeClass()`, `StatusPage` | Server Component querying `companies`, `jobs`, and latest `sync_runs` via `LEFT JOIN LATERAL` |
| [`web/src/app/api/jobs/route.ts`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/api/jobs/route.ts) | Jobs search & facet API | `parseCsvParam()`, `GET(request)` with 6 parallel SQL queries and `Cache-Control: public, s-maxage=300, stale-while-revalidate=600` | Consumed by `JobBoard.tsx`; queries `db` |
| [`web/src/app/api/revalidate/route.ts`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/app/api/revalidate/route.ts) | On-demand ISR revalidation API | `POST(request)` validating `Authorization: Bearer <REVALIDATE_SECRET>`; calls `revalidatePath('/')` and `revalidatePath('/status')` | Called by `scraper/main.py` (`trigger_revalidate()`) after live syncs |
| `web/src/app/favicon.ico` | App favicon | Binary icon | Served at `/favicon.ico` |

### `web/src/components/`

| Path | Purpose | Key Components / Functions | Interactions |
| --- | --- | --- | --- |
| [`web/src/components/JobBoard.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/components/JobBoard.tsx) | Client filter/search/pagination board | `JobBoard`, `JobSkeleton`, `updateUrl()`, `toggleCompany()`, `resetFilters()`, `getExpCount()` | Syncs filters to URL, debounces search 300ms, fetches `/api/jobs`, renders `JobCard` |
| [`web/src/components/JobCard.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/components/JobCard.tsx) | Single job listing card | `JobCard`, `formatRelativeDate()`, `workModeBadgeClass()`, `experienceBadge()` | Displays metadata badges and external `apply_url` button |
| [`web/src/components/Navbar.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/components/Navbar.tsx) | Sticky top navigation bar | `Navbar` (`/` and `/status` links) | Rendered in `layout.tsx`; includes `ThemeToggle` |
| [`web/src/components/ThemeToggle.tsx`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/web/src/components/ThemeToggle.tsx) | Light/dark theme switcher | `ThemeToggle` (toggles `.dark` class and persists `localStorage.theme`) | Pairs with `THEME_INIT_SCRIPT` in `layout.tsx` |

### `extension/` (JobPilot Autofill MV3 Chrome Extension)

| Path | Purpose | Key Contents / Functions | Interactions |
| --- | --- | --- | --- |
| [`extension/manifest.json`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/manifest.json) | MV3 extension manifest | Permissions (`storage`, `activeTab`, `scripting`), Ollama host permissions (`127.0.0.1:11434`, `localhost:11434`), content script matches & injection order | Entry config loaded by Chrome |
| [`extension/background.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/background.js) | MV3 service worker | `CHECK_OLLAMA` (`GET /api/tags`) and `DRAFT_ANSWER` (`POST /api/chat` with `CANDIDATE PROFILE` + `TARGET ROLE` prompt, CORS/timeout error handling, `cleanDraft()`) | Receives messages from `options.js` and `content.js` |
| [`extension/shared/profile.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/shared/profile.js) | Shared profile schema & storage helper | `DEFAULT_PROFILE`, `MAX_RESUME_BYTES` (4 MB), `mergeProfile()`, `loadProfile()`, `saveProfile()`, `isProfileReady()` | Loaded by `popup.html` and `options.html` |
| [`extension/content/dom.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/content/dom.js) | DOM utilities (`JP.dom`) | `setNativeValue()`, `attachResumeFile()` (`DataTransfer`), `getFieldLabelText()`, `isVisible()`, `isEmptyField()`, `isRequiredField()` | Loaded first; used by `jobContext.js`, `handlers.js`, `content.js` |
| [`extension/content/jobContext.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/content/jobContext.js) | Role & JD context extractor (`JP.jobContext`) | `extractJobContext()` (manual → JSON-LD → ATS → generic), EEO boilerplate stripping, 1,800-char truncation, 2-hour hostname `chrome.storage.local` cache | Loaded before `content.js`; provides `jobContext` for AI drafting |
| [`extension/content/handlers.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/content/handlers.js) | Form autofill engine (`JP.handlers`) | `runGreenhouse()`, `runLever()`, `runWorkday()`, `runGeneric()` (`GENERIC_RULES`), `flagNeedsReview()`, `autofill()` | Called by `content.js` using `JP.dom` |
| [`extension/content/content.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/content/content.js) | Content script & floating pill UI | `mountWidget()`, `resolveJobContext()`, `draftForTextarea()`, `draftAllEmptyReviewTextareas()`, collapsible **Paste JD** drawer, `JP_PING`/`JP_AUTOFILL`/`JP_CLEAR` listeners | Communicates with `popup.js` and `background.js` |
| [`extension/content/content.css`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/content/content.css) | Review highlights & widget styles | `.jp-filled` (green), `.jp-review` (yellow), `#jp-widget-root`, `.jp-pill`, `.jp-meta-row`, `.jp-jd-drawer`, `.jp-ai-bar` | Injected alongside content scripts |
| [`extension/popup/popup.html`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/popup/popup.html) / `.css` / [`popup.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/popup/popup.js) | Toolbar popup UI | Profile readiness badge, **Autofill This Page** (programmatic `chrome.scripting` injection via `ensureInjected()`), **Clear Highlights**, link to Options | Injects/messages content scripts on the active tab |
| [`extension/options/options.html`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/options/options.html) / `.css` / [`options.js`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/options/options.js) | Master Profile settings page | Personal/education/screening form, skills & bio summary, Ollama URL/model & **Test Ollama Connection**, 4 MB PDF resume upload, JSON export/import | Reads/writes `chrome.storage.local` via `shared/profile.js` |
| [`extension/test-form.html`](file:///C:/Users/91727/OneDrive/Desktop/job_aggregator/extension/test-form.html) | Offline test harness | Realistic `<section id="job-description">` (with EEO footer) plus Greenhouse, Lever, Workday, and generic mock form sections | Used for offline verification of autofill and role-tailored AI drafting |

---

## 7. Operations, CLI Commands & Environment Variables

### Local Setup & Database Initialization

```powershell
# Python scraper setup (Windows)
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r scraper\requirements.txt

# Initialize schema, run idempotent migrations, and seed 14 companies
.venv\Scripts\python.exe -m scraper.init_db

# Next.js web setup
cd web
npm install
npm run dev
```

### Scraper CLI & Verification Commands

```powershell
# Dry-run all enabled companies (no DB writes)
.venv\Scripts\python.exe -m scraper.main --dry-run

# Dry-run or live-sync a single company by slug
.venv\Scripts\python.exe -m scraper.main --dry-run --company amazon
.venv\Scripts\python.exe -m scraper.main --company amazon

# Live-sync all enabled companies (with classification & filtering)
.venv\Scripts\python.exe -m scraper.main

# Disable role/experience filtering (still classifies and tags every job)
.venv\Scripts\python.exe -m scraper.main --no-filter

# Reclassify existing DB rows and deactivate non-matching jobs
.venv\Scripts\python.exe -m scraper.backfill_filters

# Inspect DB health, counts, duplicates, and recent sync_runs
.venv\Scripts\python.exe -m scraper.verify_db

# Run filter unit tests
.venv\Scripts\python.exe -m unittest scraper.test_filters
```

### Next.js & Extension Verification Commands

```powershell
# Next.js typecheck, lint, and production build
cd web
npx tsc --noEmit
npm run lint
npm run build

# Chrome Extension manifest JSON & JS syntax checks (run from repo root)
node -e "JSON.parse(require('fs').readFileSync('extension/manifest.json', 'utf8')); console.log('manifest.json OK')"
Get-ChildItem -Path extension -Recurse -Filter *.js | ForEach-Object { node --check $_.FullName }
```

### Local Extension & Ollama Setup

1. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked** pointing to `extension/`.
2. Open the extension's **Edit Master Profile** page to configure your details, skills, bio summary, and optional resume PDF (stored only in `chrome.storage.local`).
3. For optional local AI drafting:
   - Install and pull the default model: `ollama pull qwen2.5:3b`
   - Allow extension origin access: set `OLLAMA_ORIGINS=chrome-extension://*` and restart Ollama (otherwise requests return HTTP `403`).
   - Enable **"Allow access to file URLs"** in `chrome://extensions` if testing against `extension/test-form.html`.

### Environment Variables & Secrets

| Variable | Example Placeholder | Where Used | Status |
| --- | --- | --- | --- |
| `DATABASE_URL` | `postgresql://<user>:<password>@<host>/<db>?sslmode=require` | `.env` / GitHub Actions (`scraper/*`) and `web/.env.local` / Vercel (`web/src/lib/db.ts`) | **Active / Required** |
| `REVALIDATE_URL` | `https://<your-app>.vercel.app/api/revalidate` | GitHub Actions / `.env` (`scraper/main.py` → `trigger_revalidate()`) | **Active / Optional** |
| `REVALIDATE_SECRET` | `<random-secret-token>` | GitHub Actions (`scraper/main.py`) & Vercel (`web/src/app/api/revalidate/route.ts`) | **Active / Optional** |
