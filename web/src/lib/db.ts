import { Pool, type QueryResult, type QueryResultRow } from "pg";

export interface JobItem {
  id: string;
  company_id: number;
  company_slug: string;
  company_name: string;
  external_id: string;
  title: string;
  department: string | null;
  locations: string[];
  work_mode: string | null;
  experience_level: string;
  role_category: string;
  apply_url: string;
  posted_at: string | null;
  first_seen_at: string;
}

export interface FacetCount {
  value: string;
  count: number;
}

export interface CompanySummary {
  slug: string;
  name: string;
  active_count: number;
}

export interface CompanyStatus {
  id: number;
  slug: string;
  name: string;
  ats_type: string;
  careers_url: string;
  is_enabled: boolean;
  last_synced_at: string | null;
  active_job_count: number;
  latest_status: string | null;
  fetched_count: number | null;
  new_count: number | null;
  closed_count: number | null;
  error_message: string | null;
  latest_started_at: string | null;
  latest_finished_at: string | null;
}

declare global {
  var __jobAggregatorPool: Pool | undefined;
}

function getPool(): Pool {
  if (!globalThis.__jobAggregatorPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("DATABASE_URL environment variable is not set");
    }
    globalThis.__jobAggregatorPool = new Pool({
      connectionString,
      max: 10,
      idleTimeoutMillis: 30_000,
    });
  }
  return globalThis.__jobAggregatorPool;
}

export const db = {
  query: <T extends QueryResultRow = QueryResultRow>(
    text: string,
    values?: unknown[]
  ): Promise<QueryResult<T>> => getPool().query<T>(text, values),
};
