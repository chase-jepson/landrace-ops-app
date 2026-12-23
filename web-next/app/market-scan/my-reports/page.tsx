import type { Metadata } from "next";
import type { ReactElement } from "react";
import { requireUser } from "@/lib/auth/require-user";
import { createServerClient } from "@/lib/supabase-server";
import type { MyReportsRow } from "@/components/compare/MyReportsTable";
import type { FilterOption } from "./MyReportsFilters";
import { MyReportsClient } from "./MyReportsClient";
import { requireFeature } from "@/lib/auth/require-feature";

export const metadata: Metadata = {
  title: "My Reports - Market Scan",
};

// Belt + suspenders: requireUser already forces a dynamic render via the
// cookie read, but stating it explicitly prevents any future static-opt-in
// from accidentally caching a stale empty-state render at the edge.
export const dynamic = "force-dynamic";

const PAGE_SIZE = 15;

// Issue #276: status filter labels. Raw API values (`reading`, `scoring`,
// `pending`, `paid`) are pipeline stages; the UI presents them all as
// "Processing" so operators see one in-flight bucket. Other values
// (`completed`, `failed`, `refunded`) fall through to titleCase.
const STATUS_LABEL_OVERRIDES: Record<string, string> = {
  reading: "Processing",
  scoring: "Processing",
  pending: "Processing",
  paid: "Processing",
};

interface PageProps {
  searchParams: Promise<{
    page?: string;
    q?: string;
    store?: string;
    city?: string;
    state?: string;
    status?: string;
  }>;
}

interface RunRow {
  id: string;
  created_at: string;
  status: string;
  home_dispensary_id: string | null;
}

interface DispensaryRow {
  id: string;
  name: string;
  city: string | null;
  state: string | null;
}

/**
 * /market-scan/my-reports — the user's past Market Scan runs, paginated +
 * filterable.
 *
 * Server-renders the table from comparison_runs (RLS-gated by
 * comparison_runs_own_select where user_id = auth.uid()). Filters are
 * URL-driven (?q=, ?store=, ?city=, ?state=, ?status=, ?page=) so
 * deep-links and the browser back button stay consistent with the
 * curated catalog pattern.
 *
 * Filter strategy: comparison_runs.home_dispensary_id is a `text` column
 * with no FK to dispensaries.id, so PostgREST cannot auto-join. We:
 *   1. fetch ALL of the user's runs once (id + home_dispensary_id +
 *      status + created_at) — there is no cohort table to scan, just
 *      one row per run, so cardinality is O(reports the user has run).
 *   2. resolve dispensary metadata (name/city/state) for the unique
 *      home_dispensary_ids.
 *   3. apply filters in JS, then paginate the filtered slice.
 *
 * For typical usage (~tens to hundreds of runs per user) this is cheap
 * and avoids any need for a denormalized search column on
 * comparison_runs. If usage grows beyond ~5k runs/user we can revisit
 * with a denormalized home_store_name column.
 *
 * The client wrapper owns the wizard-modal state so the empty-state CTA
 * can launch the wizard in place.
 */
export default async function MyReportsPage({
  searchParams,
}: PageProps): Promise<ReactElement> {
  await requireFeature("market_scan_enabled");
  const sp = await searchParams;
  const requestedPage = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const filters = {
    q: (sp.q ?? "").trim(),
    store: (sp.store ?? "").trim(),
    city: (sp.city ?? "").trim(),
    state: (sp.state ?? "").trim(),
    status: (sp.status ?? "").trim(),
  };

  const user = await requireUser();
  const supabase = await createServerClient();

  // Pull the full set of this user's runs. RLS confines to user_id;
  // typical operator has at most a few hundred so this stays small.
  const { data: rawRuns } = await supabase
    .from("comparison_runs")
    .select("id, created_at, status, home_dispensary_id")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  const allRuns = (rawRuns ?? []) as RunRow[];

  // Resolve home dispensary metadata for the runs.
  const dispIds = Array.from(
    new Set(
      allRuns.map((r) => r.home_dispensary_id).filter(Boolean) as string[],
    ),
  );
  const storeById = new Map<
    string,
    { name: string; city: string | null; state: string | null }
  >();
  if (dispIds.length > 0) {
    const { data: stores } = await supabase
      .from("dispensaries")
      .select("id, name, city, state")
      .in("id", dispIds);
    for (const s of (stores ?? []) as DispensaryRow[]) {
      storeById.set(s.id, { name: s.name, city: s.city, state: s.state });
    }
  }

  // Decorate each run with denormalized store fields so filters and the
  // table can read them without a second lookup per row.
  const decorated = allRuns.map((r) => {
    const store = r.home_dispensary_id
      ? storeById.get(r.home_dispensary_id)
      : null;
    return {
      ...r,
      store_name: store?.name ?? null,
      store_city: store?.city ?? null,
      store_state: store?.state ?? null,
    };
  });

  // Distinct values for the filter dropdowns — built from the
  // unfiltered population so the user can pivot freely.
  const stores: FilterOption[] = uniqueOptions(
    decorated.map((r) => r.store_name).filter(Boolean) as string[],
  );
  const cities: FilterOption[] = uniqueOptions(
    decorated.map((r) => r.store_city).filter(Boolean) as string[],
  );
  const states: FilterOption[] = uniqueOptions(
    decorated.map((r) => r.store_state).filter(Boolean) as string[],
  );
  // Build status options grouped by display label (issue #276: raw
  // 'reading'/'scoring'/'pending'/'paid' all collapse to "Processing").
  // The filter value IS the display label so URL params read like
  // ?status=Processing and the matcher compares row's display label.
  function statusLabel(raw: string): string {
    return STATUS_LABEL_OVERRIDES[raw.toLowerCase()] ?? titleCase(raw);
  }
  const seenLabels = new Set<string>();
  const statuses: FilterOption[] = [];
  for (const raw of decorated.map((r) => r.status).filter(Boolean) as string[]) {
    const label = statusLabel(raw);
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);
    statuses.push({ value: label, label });
  }
  statuses.sort((a, b) => a.label.localeCompare(b.label));

  // Apply filters — case-insensitive contains for free-text, exact match
  // for the dropdowns.
  const qLower = filters.q.toLowerCase();
  const filtered = decorated.filter((r) => {
    if (filters.store && r.store_name !== filters.store) return false;
    if (filters.city && r.store_city !== filters.city) return false;
    if (filters.state && r.store_state !== filters.state) return false;
    if (filters.status && statusLabel(r.status ?? "") !== filters.status) return false;
    if (qLower) {
      const haystack = `${r.store_name ?? ""} ${r.store_city ?? ""} ${
        r.store_state ?? ""
      }`.toLowerCase();
      if (!haystack.includes(qLower)) return false;
    }
    return true;
  });

  const total = filtered.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Clamp the requested page so a far-out ?page=999 lands on the last page
  // (or page 1 when filters yield zero rows).
  const currentPage = Math.min(requestedPage, pageCount);
  const fromIdx = (currentPage - 1) * PAGE_SIZE;
  const toIdx = fromIdx + PAGE_SIZE;
  const slice = filtered.slice(fromIdx, toIdx);

  const rows: MyReportsRow[] = slice.map((r) => ({
    id: r.id,
    created_at: r.created_at,
    status: r.status,
    store_name: r.store_name,
    store_city: r.store_city,
    store_state: r.store_state,
  }));

  return (
    <div className="-my-4 flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold leading-8 text-text-primary">
          My Reports
        </h1>
        <p className="text-sm leading-6 text-text-secondary">
          Every Market Scan you&apos;ve run, sorted by most recent.
        </p>
      </header>
      <MyReportsClient
        rows={rows}
        total={total}
        unfilteredTotal={decorated.length}
        currentPage={currentPage}
        pageSize={PAGE_SIZE}
        filters={filters}
        filterOptions={{ stores, cities, states, statuses }}
      />
    </div>
  );
}

function uniqueOptions(values: string[]): FilterOption[] {
  const seen = new Set<string>();
  const out: FilterOption[] = [];
  for (const v of values) {
    if (seen.has(v)) continue;
    seen.add(v);
    out.push({ value: v, label: v });
  }
  out.sort((a, b) => a.label.localeCompare(b.label));
  return out;
}

function titleCase(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}
