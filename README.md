# Job Aggregator

Automated **0–2 years / fresher** tech job aggregator pulling open roles directly from company career portals and ATS APIs into Neon PostgreSQL, served through a Next.js App Router web app.

For the full two-plane architecture, Mermaid diagrams, database schema, active company/ATS matrix, end-to-end workflows, and file-by-file breakdown, see **[ARCHITECTURE.md](ARCHITECTURE.md)**.

## Quick Start

### 1. Database & Python Scraper

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r scraper\requirements.txt
.venv\Scripts\python.exe -m scraper.init_db
.venv\Scripts\python.exe -m scraper.main --dry-run --company inmobi
```

### 2. Web App

```powershell
cd web
npm install
npm run dev
```

to run main job-aggregator website :- https://job-aggregator-sand.vercel.app/


Configure `DATABASE_URL` in `.env` (for `scraper/`) and `web/.env.local` (for `web/`). See [ARCHITECTURE.md](ARCHITECTURE.md#7-operations-cli-commands--environment-variables) for all CLI commands, tests, and environment variables.
