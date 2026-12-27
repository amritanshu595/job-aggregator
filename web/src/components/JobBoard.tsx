"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { CompanySummary, FacetCount, JobItem } from "@/lib/db";
import { JobCard } from "@/components/JobCard";

interface JobsResponse {
  jobs: JobItem[];
  total: number;
  page: number;
  totalPages: number;
  facets: {
    companies: CompanySummary[];
    locations: string[];
    experienceLevels: FacetCount[];
    roleCategories: FacetCount[];
  };
}

const DEFAULT_EXPERIENCE = "fresher,unspecified";

const EXPERIENCE_OPTIONS = [
  { value: "fresher,unspecified", label: "0–2 Yrs + Unspecified" },
  { value: "fresher", label: "0–2 Yrs / Fresher" },
  { value: "unspecified", label: "Entry / Unspecified" },
  { value: "all", label: "All" },
];

const ROLE_OPTIONS = [
  { value: "", label: "All Roles" },
  { value: "swe", label: "SWE" },
  { value: "data", label: "Data" },
  { value: "ml", label: "ML / AI" },
  { value: "devops", label: "DevOps" },
];

const WORK_MODES = [
  { value: "", label: "All work modes" },
  { value: "remote", label: "Remote" },
  { value: "hybrid", label: "Hybrid" },
  { value: "onsite", label: "Onsite" },
];

function JobSkeleton() {
  return (
    <div className="animate-pulse rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1 space-y-3">
          <div className="flex gap-2">
            <div className="h-5 w-16 rounded-md bg-zinc-200 dark:bg-zinc-700" />
            <div className="h-5 w-24 rounded-md bg-zinc-100 dark:bg-zinc-800" />
            <div className="h-5 w-14 rounded-md bg-zinc-100 dark:bg-zinc-800" />
          </div>
          <div className="h-5 w-2/3 rounded-md bg-zinc-200 dark:bg-zinc-700" />
          <div className="flex gap-2">
            <div className="h-5 w-24 rounded-md bg-zinc-100 dark:bg-zinc-800" />
            <div className="h-5 w-20 rounded-md bg-zinc-100 dark:bg-zinc-800" />
          </div>
        </div>
        <div className="h-9 w-20 rounded-lg bg-zinc-200 dark:bg-zinc-700" />
      </div>
    </div>
  );
}

export function JobBoard() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const qParam = searchParams.get("q") ?? "";
  const companyParam = searchParams.get("company") ?? "";
  const locationParam = searchParams.get("location") ?? "";
  const workModeParam = searchParams.get("work_mode") ?? "";
  const roleParam = searchParams.get("role") ?? "";
  const experienceParam = searchParams.get("experience") ?? DEFAULT_EXPERIENCE;
  const pageParamRaw = Number.parseInt(searchParams.get("page") ?? "1", 10);
  const currentPage =
    Number.isFinite(pageParamRaw) && pageParamRaw > 0 ? pageParamRaw : 1;

  const selectedCompanies = companyParam
    ? companyParam
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const [searchInput, setSearchInput] = useState(qParam);
  const [prevQParam, setPrevQParam] = useState(qParam);
  const [data, setData] = useState<JobsResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (prevQParam !== qParam) {
    setPrevQParam(qParam);
    setSearchInput(qParam);
  }

  const updateUrl = useCallback(
    (updates: {
      q?: string;
      company?: string[];
      location?: string;
      work_mode?: string;
      role?: string;
      experience?: string;
      page?: number;
    }) => {
      const next = new URLSearchParams(searchParams.toString());

      if (updates.q !== undefined) {
        if (updates.q.trim()) {
          next.set("q", updates.q.trim());
        } else {
          next.delete("q");
        }
      }

      if (updates.company !== undefined) {
        if (updates.company.length > 0) {
          next.set("company", updates.company.join(","));
        } else {
          next.delete("company");
        }
      }

      if (updates.location !== undefined) {
        if (updates.location) {
          next.set("location", updates.location);
        } else {
          next.delete("location");
        }
      }

      if (updates.work_mode !== undefined) {
        if (updates.work_mode) {
          next.set("work_mode", updates.work_mode);
        } else {
          next.delete("work_mode");
        }
      }

      if (updates.role !== undefined) {
        if (updates.role) {
          next.set("role", updates.role);
        } else {
          next.delete("role");
        }
      }

      if (updates.experience !== undefined) {
        if (updates.experience === DEFAULT_EXPERIENCE) {
          next.delete("experience");
        } else {
          next.set("experience", updates.experience);
        }
      }

      if (updates.page !== undefined) {
        if (updates.page > 1) {
          next.set("page", String(updates.page));
        } else {
          next.delete("page");
        }
      }

      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams]
  );

  // Debounce keyword search input (300ms) and sync to URL query param
  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === qParam.trim()) {
      return;
    }

    const timer = window.setTimeout(() => {
      updateUrl({ q: trimmed, page: 1 });
    }, 300);

    return () => window.clearTimeout(timer);
  }, [searchInput, qParam, updateUrl]);

  // Fetch jobs whenever URL query params change
  useEffect(() => {
    const controller = new AbortController();
    const apiParams = new URLSearchParams();
    if (qParam) apiParams.set("q", qParam);
    if (companyParam) apiParams.set("company", companyParam);
    if (locationParam) apiParams.set("location", locationParam);
    if (workModeParam) apiParams.set("work_mode", workModeParam);
    if (roleParam) apiParams.set("role", roleParam);
    if (experienceParam && experienceParam !== "all") {
      apiParams.set("experience", experienceParam);
    }
    apiParams.set("page", String(currentPage));
    apiParams.set("limit", "25");

    async function load() {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/jobs?${apiParams.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Request failed (${res.status})`);
        }
        const json = (await res.json()) as JobsResponse;
        setData(json);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Failed to load jobs");
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }

    load();
    return () => controller.abort();
  }, [
    qParam,
    companyParam,
    locationParam,
    workModeParam,
    roleParam,
    experienceParam,
    currentPage,
  ]);

  const toggleCompany = (slug: string) => {
    const exists = selectedCompanies.includes(slug);
    const next = exists
      ? selectedCompanies.filter((item) => item !== slug)
      : [...selectedCompanies, slug];
    updateUrl({ company: next, page: 1 });
  };

  const resetFilters = () => {
    setSearchInput("");
    router.replace(pathname, { scroll: false });
  };

  const hasActiveFilters = Boolean(
    qParam ||
      selectedCompanies.length > 0 ||
      locationParam ||
      workModeParam ||
      roleParam ||
      experienceParam !== DEFAULT_EXPERIENCE
  );

  const companies = data?.facets.companies ?? [];
  const locations = data?.facets.locations ?? [];
  const roleCountMap = new Map(
    (data?.facets.roleCategories ?? []).map((item) => [item.value, item.count])
  );
  const expCountMap = new Map(
    (data?.facets.experienceLevels ?? []).map((item) => [
      item.value,
      item.count,
    ])
  );

  const getExpCount = (optionValue: string): number | null => {
    if (!data) return null;
    if (optionValue === "all") {
      return (data.facets.experienceLevels ?? []).reduce(
        (sum, item) => sum + item.count,
        0
      );
    }
    return optionValue
      .split(",")
      .reduce((sum, key) => sum + (expCountMap.get(key) ?? 0), 0);
  };

  const totalPages = data?.totalPages ?? 1;
  const total = data?.total ?? 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            Open Tech Roles
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {isLoading && !data
              ? "Loading active openings..."
              : `${total.toLocaleString()} active ${total === 1 ? "role" : "roles"}`}
          </p>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="self-start rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 sm:self-auto"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* Filters panel */}
      <section className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="md:col-span-6">
            <label htmlFor="job-search" className="sr-only">
              Search jobs
            </label>
            <input
              id="job-search"
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title or department (e.g. backend, intern, data)..."
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-900 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-zinc-400 dark:focus:bg-zinc-900"
            />
          </div>

          <div className="md:col-span-3">
            <label htmlFor="location-filter" className="sr-only">
              Filter by location
            </label>
            <select
              id="location-filter"
              value={locationParam}
              onChange={(e) =>
                updateUrl({ location: e.target.value, page: 1 })
              }
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-zinc-400 dark:focus:bg-zinc-900"
            >
              <option value="">All locations</option>
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
              {locationParam && !locations.includes(locationParam) && (
                <option value={locationParam}>{locationParam}</option>
              )}
            </select>
          </div>

          <div className="md:col-span-3">
            <label htmlFor="work-mode-filter" className="sr-only">
              Filter by work mode
            </label>
            <select
              id="work-mode-filter"
              value={workModeParam}
              onChange={(e) =>
                updateUrl({ work_mode: e.target.value, page: 1 })
              }
              className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 focus:border-zinc-900 focus:bg-white focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100 dark:focus:border-zinc-400 dark:focus:bg-zinc-900"
            >
              {WORK_MODES.map((mode) => (
                <option key={mode.value || "all"} value={mode.value}>
                  {mode.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Experience pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
            Experience
          </span>
          {EXPERIENCE_OPTIONS.map((option) => {
            const active = experienceParam === option.value;
            const count = getExpCount(option.value);
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => updateUrl({ experience: option.value, page: 1 })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? option.value === "fresher"
                      ? "border-emerald-700 bg-emerald-700 text-white dark:border-emerald-500 dark:bg-emerald-600"
                      : "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
                }`}
              >
                <span>{option.label}</span>
                {count !== null && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active
                        ? option.value === "fresher"
                          ? "bg-white/20 text-white"
                          : "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900"
                        : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Role pills */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
            Role
          </span>
          {ROLE_OPTIONS.map((option) => {
            const active = roleParam === option.value;
            const count = option.value
              ? roleCountMap.get(option.value) ?? 0
              : null;
            return (
              <button
                key={option.value || "all-roles"}
                type="button"
                onClick={() => updateUrl({ role: option.value, page: 1 })}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-indigo-700 bg-indigo-700 text-white dark:border-indigo-500 dark:bg-indigo-600"
                    : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
                }`}
              >
                <span>{option.label}</span>
                {count !== null && data && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {count.toLocaleString()}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Company pills */}
        {companies.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium uppercase tracking-wide text-zinc-400 dark:text-zinc-500">
              Company
            </span>
            {companies.map((company) => {
              const active = selectedCompanies.includes(company.slug);
              return (
                <button
                  key={company.slug}
                  type="button"
                  onClick={() => toggleCompany(company.slug)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-800"
                  }`}
                >
                  <span>{company.name}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active
                        ? "bg-white/20 text-white dark:bg-zinc-900/15 dark:text-zinc-900"
                        : "bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
                    }`}
                  >
                    {company.active_count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Results */}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300">
          Could not load jobs: {error}
        </div>
      )}

      {isLoading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading jobs">
          {Array.from({ length: 6 }).map((_, idx) => (
            <JobSkeleton key={idx} />
          ))}
        </div>
      ) : data && data.jobs.length > 0 ? (
        <div className="space-y-3">
          {data.jobs.map((job) => (
            <JobCard key={job.id} job={job} />
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-white px-6 py-14 text-center dark:border-zinc-700 dark:bg-zinc-900">
          <h2 className="text-base font-medium text-zinc-900 dark:text-zinc-100">
            No jobs found
          </h2>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            {hasActiveFilters
              ? "Try adjusting or clearing your filters to see more roles."
              : "No active roles are available right now."}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex items-center rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Pagination */}
      {!isLoading && data && totalPages > 1 && (
        <nav
          className="flex items-center justify-between border-t border-zinc-200 pt-4 dark:border-zinc-800"
          aria-label="Pagination"
        >
          <p className="text-sm text-zinc-500 tabular-nums dark:text-zinc-400">
            Page {currentPage} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={currentPage <= 1}
              onClick={() => updateUrl({ page: currentPage - 1 })}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={currentPage >= totalPages}
              onClick={() => updateUrl({ page: currentPage + 1 })}
              className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Next
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}
