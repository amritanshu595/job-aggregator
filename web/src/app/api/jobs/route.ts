import { NextRequest, NextResponse } from "next/server";
import {
  db,
  type CompanySummary,
  type FacetCount,
  type JobItem,
} from "@/lib/db";

function parseCsvParam(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const q = searchParams.get("q")?.trim() ?? "";
    const location = searchParams.get("location")?.trim() ?? "";
    const workMode = searchParams.get("work_mode")?.trim() ?? "";

    const rawPage = Number.parseInt(searchParams.get("page") ?? "1", 10);
    const page = Number.isFinite(rawPage) && rawPage > 0 ? rawPage : 1;

    const rawLimit = Number.parseInt(searchParams.get("limit") ?? "25", 10);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 50) : 25;
    const offset = (page - 1) * limit;

    const companiesFilter = parseCsvParam(searchParams.get("company"));
    const experienceFilter = parseCsvParam(searchParams.get("experience"));
    const roleFilter = parseCsvParam(searchParams.get("role"));

    const conditions: string[] = ["j.is_active = TRUE"];
    const params: unknown[] = [];

    if (q) {
      params.push(q);
      const tsIdx = params.length;
      params.push(`%${q}%`);
      const likeIdx = params.length;
      conditions.push(
        `(j.search_vector @@ plainto_tsquery('english', $${tsIdx}) OR j.title ILIKE $${likeIdx})`
      );
    }

    if (companiesFilter.length > 0) {
      params.push(companiesFilter);
      conditions.push(`c.slug = ANY($${params.length}::text[])`);
    }

    if (experienceFilter.length > 0) {
      params.push(experienceFilter);
      conditions.push(`j.experience_level = ANY($${params.length}::text[])`);
    }

    if (roleFilter.length > 0) {
      params.push(roleFilter);
      conditions.push(`j.role_category = ANY($${params.length}::text[])`);
    }

    if (location) {
      params.push(`%${location}%`);
      conditions.push(
        `EXISTS (SELECT 1 FROM unnest(j.locations) loc WHERE loc ILIKE $${params.length})`
      );
    }

    if (workMode) {
      params.push(workMode);
      conditions.push(`LOWER(COALESCE(j.work_mode, '')) = LOWER($${params.length})`);
    }

    const whereClause = conditions.join(" AND ");

    const countQuery = `
      SELECT COUNT(*)::int AS total
      FROM jobs j
      JOIN companies c ON c.id = j.company_id
      WHERE ${whereClause}
    `;

    const jobsParams = [...params, limit, offset];
    const limitIdx = params.length + 1;
    const offsetIdx = params.length + 2;

    const jobsQuery = `
      SELECT
        j.id::text AS id,
        j.company_id,
        c.slug AS company_slug,
        c.name AS company_name,
        j.external_id,
        j.title,
        j.department,
        j.locations,
        j.work_mode,
        j.experience_level,
        j.role_category,
        j.apply_url,
        j.posted_at,
        j.first_seen_at
      FROM jobs j
      JOIN companies c ON c.id = j.company_id
      WHERE ${whereClause}
      ORDER BY COALESCE(j.posted_at, j.first_seen_at) DESC, j.id DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    `;

    const companiesFacetQuery = `
      SELECT
        c.slug,
        c.name,
        COUNT(j.id)::int AS active_count
      FROM companies c
      LEFT JOIN jobs j ON j.company_id = c.id AND j.is_active = TRUE
      WHERE c.is_enabled = TRUE
      GROUP BY c.id, c.slug, c.name
      ORDER BY active_count DESC, c.name ASC
    `;

    const locationsFacetQuery = `
      SELECT loc, COUNT(*)::int AS count
      FROM jobs j,
      LATERAL unnest(j.locations) AS loc
      WHERE j.is_active = TRUE AND BTRIM(loc) <> ''
      GROUP BY loc
      ORDER BY count DESC, loc ASC
      LIMIT 40
    `;

    const experienceFacetQuery = `
      SELECT j.experience_level AS value, COUNT(*)::int AS count
      FROM jobs j
      WHERE j.is_active = TRUE
      GROUP BY j.experience_level
      ORDER BY count DESC, j.experience_level ASC
    `;

    const roleFacetQuery = `
      SELECT j.role_category AS value, COUNT(*)::int AS count
      FROM jobs j
      WHERE j.is_active = TRUE
      GROUP BY j.role_category
      ORDER BY count DESC, j.role_category ASC
    `;

    const [
      countRes,
      jobsRes,
      companiesFacetRes,
      locationsFacetRes,
      experienceFacetRes,
      roleFacetRes,
    ] = await Promise.all([
      db.query(countQuery, params),
      db.query(jobsQuery, jobsParams),
      db.query(companiesFacetQuery),
      db.query(locationsFacetQuery),
      db.query(experienceFacetQuery),
      db.query(roleFacetQuery),
    ]);

    const total: number = (countRes.rows[0]?.total as number | undefined) ?? 0;
    const totalPages = Math.max(1, Math.ceil(total / limit));

    const jobs: JobItem[] = jobsRes.rows.map((row) => ({
      id: String(row.id),
      company_id: Number(row.company_id),
      company_slug: String(row.company_slug),
      company_name: String(row.company_name),
      external_id: String(row.external_id),
      title: String(row.title),
      department: row.department ? String(row.department) : null,
      locations: Array.isArray(row.locations)
        ? row.locations.map((loc: unknown) => String(loc))
        : [],
      work_mode: row.work_mode ? String(row.work_mode) : null,
      experience_level: String(row.experience_level ?? "unspecified"),
      role_category: String(row.role_category ?? "other"),
      apply_url: String(row.apply_url),
      posted_at: row.posted_at ? new Date(row.posted_at).toISOString() : null,
      first_seen_at: new Date(row.first_seen_at).toISOString(),
    }));

    const companies: CompanySummary[] = companiesFacetRes.rows.map((row) => ({
      slug: String(row.slug),
      name: String(row.name),
      active_count: Number(row.active_count),
    }));

    const locations: string[] = locationsFacetRes.rows.map((row) =>
      String(row.loc)
    );

    const experienceLevels: FacetCount[] = experienceFacetRes.rows.map(
      (row) => ({
        value: String(row.value),
        count: Number(row.count),
      })
    );

    const roleCategories: FacetCount[] = roleFacetRes.rows.map((row) => ({
      value: String(row.value),
      count: Number(row.count),
    }));

    return NextResponse.json(
      {
        jobs,
        total,
        page,
        totalPages,
        facets: {
          companies,
          locations,
          experienceLevels,
          roleCategories,
        },
      },
      {
        headers: {
          "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/jobs failed:", error);
    return NextResponse.json(
      { error: "Failed to load jobs" },
      { status: 500 }
    );
  }
}
