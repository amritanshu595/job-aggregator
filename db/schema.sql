CREATE TABLE IF NOT EXISTS companies (
    id SERIAL PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    ats_type TEXT NOT NULL,--Applicant Tracking System (ATS)/Platform
    careers_url TEXT NOT NULL,
    config JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    last_synced_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS jobs (
    id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    external_id TEXT NOT NULL,
    title TEXT NOT NULL,
    department TEXT,
    locations TEXT[] NOT NULL DEFAULT '{}'::text[],
    work_mode TEXT,
    apply_url TEXT NOT NULL,
    posted_at TIMESTAMPTZ,
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    missed_runs INTEGER NOT NULL DEFAULT 0,
    experience_level TEXT NOT NULL DEFAULT 'unspecified',
    role_category TEXT NOT NULL DEFAULT 'other',
    search_vector TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('english', coalesce(title, '') || ' ' || coalesce(department, ''))
    ) STORED,
    UNIQUE (company_id, external_id)
);

CREATE TABLE IF NOT EXISTS sync_runs (
    id BIGSERIAL PRIMARY KEY,
    company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL,
    fetched_count INTEGER NOT NULL DEFAULT 0,
    new_count INTEGER NOT NULL DEFAULT 0,
    closed_count INTEGER NOT NULL DEFAULT 0,
    error_message TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_active_first_seen
    ON jobs (first_seen_at DESC)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_jobs_active_company_last_seen
    ON jobs (company_id, last_seen_at)
    WHERE is_active = TRUE;

CREATE INDEX IF NOT EXISTS idx_jobs_locations_gin
    ON jobs USING GIN (locations);

CREATE INDEX IF NOT EXISTS idx_jobs_search_vector_gin
    ON jobs USING GIN (search_vector);

CREATE INDEX IF NOT EXISTS idx_jobs_exp_role
    ON jobs (experience_level, role_category)
    WHERE is_active = TRUE;
