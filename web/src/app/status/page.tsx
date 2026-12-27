import { db, type CompanyStatus } from "@/lib/db";

export const revalidate = 60;

async function getCompanyStatuses(): Promise<CompanyStatus[]> {
  const result = await db.query(`
    SELECT
      c.id,
      c.slug,
      c.name,
      c.ats_type,
      c.careers_url,
      c.is_enabled,
      c.last_synced_at,
      COALESCE(jc.active_job_count, 0)::int AS active_job_count,
      sr.status AS latest_status,
      sr.fetched_count,
      sr.new_count,
      sr.closed_count,
      sr.error_message,
      sr.started_at AS latest_started_at,
      sr.finished_at AS latest_finished_at
    FROM companies c
    LEFT JOIN (
      SELECT company_id, COUNT(*)::int AS active_job_count
      FROM jobs
      WHERE is_active = TRUE
      GROUP BY company_id
    ) jc ON jc.company_id = c.id
    LEFT JOIN LATERAL (
      SELECT
        status,
        fetched_count,
        new_count,
        closed_count,
        error_message,
        started_at,
        finished_at
      FROM sync_runs
      WHERE company_id = c.id
      ORDER BY started_at DESC, id DESC
      LIMIT 1
    ) sr ON TRUE
    ORDER BY c.is_enabled DESC, active_job_count DESC, c.name ASC
  `);

  return result.rows.map((row) => ({
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    ats_type: String(row.ats_type),
    careers_url: String(row.careers_url),
    is_enabled: Boolean(row.is_enabled),
    last_synced_at: row.last_synced_at
      ? new Date(row.last_synced_at).toISOString()
      : null,
    active_job_count: Number(row.active_job_count),
    latest_status: row.latest_status ? String(row.latest_status) : null,
    fetched_count:
      row.fetched_count !== null && row.fetched_count !== undefined
        ? Number(row.fetched_count)
        : null,
    new_count:
      row.new_count !== null && row.new_count !== undefined
        ? Number(row.new_count)
        : null,
    closed_count:
      row.closed_count !== null && row.closed_count !== undefined
        ? Number(row.closed_count)
        : null,
    error_message: row.error_message ? String(row.error_message) : null,
    latest_started_at: row.latest_started_at
      ? new Date(row.latest_started_at).toISOString()
      : null,
    latest_finished_at: row.latest_finished_at
      ? new Date(row.latest_finished_at).toISOString()
      : null,
  }));
}

function formatDateTime(value: string | null): string {
  if (!value) return "Never";
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case "success":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800";
    case "aborted":
      return "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800";
    case "failed":
      return "bg-red-50 text-red-700 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800";
    default:
      return "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700";
  }
}

export default async function StatusPage() {
  let rows: CompanyStatus[] = [];
  let loadError: string | null = null;

  try {
    rows = await getCompanyStatuses();
  } catch (err) {
    console.error("Failed to load scraper status:", err);
    loadError = "Unable to connect to the database to load scraper status.";
  }

  const enabledCount = rows.filter((r) => r.is_enabled).length;
  const totalActiveJobs = rows.reduce((sum, r) => sum + r.active_job_count, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
          Scraper Status
        </h1>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          {loadError
            ? "Database status unavailable."
            : `${enabledCount} of ${rows.length} companies enabled · ${totalActiveJobs.toLocaleString()} active jobs`}
        </p>
      </div>

      {loadError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          {loadError}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-zinc-200 text-left text-sm dark:divide-zinc-800">
              <thead className="bg-zinc-50 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:bg-zinc-950 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3">Company</th>
                  <th className="px-4 py-3">ATS Type</th>
                  <th className="px-4 py-3">State</th>
                  <th className="px-4 py-3 text-right">Active Jobs</th>
                  <th className="px-4 py-3">Last Synced</th>
                  <th className="px-4 py-3">Latest Run</th>
                  <th className="px-4 py-3 text-right">Fetched / New / Closed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {rows.map((company) => {
                  const status = company.latest_status ?? "never";
                  const showError =
                    (status === "failed" || status === "aborted") &&
                    company.error_message;

                  return (
                    <tr
                      key={company.id}
                      className="align-top hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40"
                    >
                      <td className="px-4 py-3.5">
                        <a
                          href={company.careers_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                        >
                          {company.name}
                        </a>
                        <div className="text-xs text-zinc-400 dark:text-zinc-500">
                          {company.slug}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-zinc-600 dark:text-zinc-300">
                        {company.ats_type}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${
                            company.is_enabled
                              ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
                              : "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700"
                          }`}
                        >
                          {company.is_enabled ? "Enabled" : "Disabled"}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                        {company.active_job_count.toLocaleString()}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-zinc-600 dark:text-zinc-300">
                        {formatDateTime(company.last_synced_at)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium capitalize ring-1 ring-inset ${statusBadgeClass(
                            status
                          )}`}
                        >
                          {status}
                        </span>
                        {showError && (
                          <p className="mt-1.5 max-w-xs break-words text-xs text-red-600 dark:text-red-400">
                            {company.error_message}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap tabular-nums text-zinc-600 dark:text-zinc-300">
                        {company.latest_status ? (
                          <span>
                            {company.fetched_count ?? 0} /{" "}
                            {company.new_count ?? 0} /{" "}
                            {company.closed_count ?? 0}
                          </span>
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-600">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
