import type { JobItem } from "@/lib/db";

function formatRelativeDate(dateString: string): string {
  const date = new Date(dateString);
  const diffMs = Date.now() - date.getTime();
  if (Number.isNaN(diffMs) || diffMs < 0) {
    return "Just now";
  }

  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;

  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

function workModeBadgeClass(workMode: string): string {
  const normalized = workMode.toLowerCase();
  if (normalized === "remote") {
    return "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800";
  }
  if (normalized === "hybrid") {
    return "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800";
  }
  return "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800";
}

function formatWorkMode(workMode: string): string {
  return workMode.charAt(0).toUpperCase() + workMode.slice(1).toLowerCase();
}

const ROLE_LABELS: Record<string, string> = {
  swe: "SWE",
  data: "Data",
  ml: "ML / AI",
  devops: "DevOps",
  other: "Other",
};

function experienceBadge(level: string): { label: string; className: string } {
  if (level === "fresher") {
    return {
      label: "0–2 Yrs / Fresher",
      className:
        "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800",
    };
  }
  if (level === "senior") {
    return {
      label: "Senior",
      className:
        "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800",
    };
  }
  return {
    label: "Entry / Unspecified",
    className:
      "bg-zinc-100 text-zinc-600 ring-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:ring-zinc-700",
  };
}

export function JobCard({ job }: { job: JobItem }) {
  const dateSource = job.posted_at ?? job.first_seen_at;
  const dateLabel = job.posted_at ? "Posted" : "Seen";
  const visibleLocations = job.locations.slice(0, 4);
  const extraLocations = job.locations.length - visibleLocations.length;
  const exp = experienceBadge(job.experience_level);
  const roleLabel = ROLE_LABELS[job.role_category] ?? job.role_category;

  return (
    <article className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-white p-5 transition-colors hover:border-zinc-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center rounded-md bg-zinc-900 px-2 py-0.5 text-xs font-medium text-white dark:bg-zinc-100 dark:text-zinc-900">
            {job.company_name}
          </span>
          <span
            className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${exp.className}`}
          >
            {exp.label}
          </span>
          <span className="inline-flex items-center rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:ring-indigo-800">
            {roleLabel}
          </span>
          {job.department && (
            <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {job.department}
            </span>
          )}
          {job.work_mode && (
            <span
              className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${workModeBadgeClass(
                job.work_mode
              )}`}
            >
              {formatWorkMode(job.work_mode)}
            </span>
          )}
          <span className="text-xs text-zinc-400 dark:text-zinc-500">
            {dateLabel} {formatRelativeDate(dateSource)}
          </span>
        </div>

        <h2 className="text-base font-semibold leading-snug text-zinc-900 dark:text-zinc-100">
          {job.title}
        </h2>

        {visibleLocations.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {visibleLocations.map((loc) => (
              <span
                key={loc}
                className="inline-flex items-center rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300"
              >
                {loc}
              </span>
            ))}
            {extraLocations > 0 && (
              <span className="inline-flex items-center rounded-md bg-zinc-100 px-2 py-0.5 text-xs text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
                +{extraLocations} more
              </span>
            )}
          </div>
        )}
      </div>

      <div className="shrink-0">
        <a
          href={job.apply_url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-full items-center justify-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200 sm:w-auto"
        >
          Apply
        </a>
      </div>
    </article>
  );
}
