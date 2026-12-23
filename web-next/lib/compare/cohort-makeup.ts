// PR 1.3 (#180, #183, #184): the cohort can include cross-state competitors
// because nearest-neighbor selection ignores state borders. The home store in
// New Jersey might compete most directly with New York operators 4 miles
// away. Cohort selection logic is intentional - this util surfaces the mix
// so the report copy never reads as same-state when it isn't.
//
// Pure functions, fully typed, no React. Consumed by the leaderboard table
// and the cover/summary callout in PaidReportView.

import type { LeaderboardRow } from "@/lib/compare/report";

export interface CohortStateBreakdownEntry {
  state: string;
  count: number;
}

export interface CohortMakeup {
  /** State breakdown ordered with home state first (when provided), then by
   *  count desc. Stable for ties via insertion order. */
  breakdown: CohortStateBreakdownEntry[];
  /** Max distance (miles) across the cohort - matches the leaderboard's
   *  rounded distance display so the callout cannot disagree with the rows. */
  maxMiles: number;
  /** True when the cohort spans more than one state. */
  isMixed: boolean;
}

/**
 * Roll up a leaderboard's state distribution into a callout-ready breakdown.
 *
 * Rows with no state (null/undefined/empty string) are ignored - we only
 * show the breakdown for cohorts where state info is present.
 *
 * @param rows - leaderboard rows excluding the home store (matches existing
 *               LeaderboardTable contract)
 * @param homeState - optional 2-letter code; when provided, the home state
 *                    is sorted to the front so New Jersey operators see
 *                    "NJ + NY" not "NY + NJ" even when the NY count is larger
 */
export function computeCohortMakeup(
  rows: ReadonlyArray<LeaderboardRow>,
  homeState?: string,
): CohortMakeup {
  if (rows.length === 0) {
    return { breakdown: [], maxMiles: 0, isMixed: false };
  }

  const counts = new Map<string, number>();
  let maxMiles = 0;
  for (const row of rows) {
    const state = (row.state ?? "").trim();
    if (state.length > 0) {
      counts.set(state, (counts.get(state) ?? 0) + 1);
    }
    if (typeof row.miles === "number" && row.miles > maxMiles) {
      maxMiles = row.miles;
    }
  }

  const entries: CohortStateBreakdownEntry[] = Array.from(
    counts.entries(),
    ([state, count]) => ({ state, count }),
  );

  // Stable sort: home state first, then count desc, then preserve insertion
  // order for ties (Array.prototype.sort is stable in V8 / TS5).
  const homeStateNormalized = (homeState ?? "").trim().toUpperCase();
  const sorted = [...entries].sort((a, b) => {
    const aIsHome = a.state.toUpperCase() === homeStateNormalized;
    const bIsHome = b.state.toUpperCase() === homeStateNormalized;
    if (aIsHome && !bIsHome) return -1;
    if (bIsHome && !aIsHome) return 1;
    return b.count - a.count;
  });

  return {
    breakdown: sorted,
    maxMiles,
    isMixed: sorted.length > 1,
  };
}

/**
 * Format a cohort makeup as a single muted line for the report cover.
 *
 * Examples:
 * - "Cohort: 10 NJ stores within 12 mi."
 * - "Cohort: 5 NJ + 5 NY stores within 12 mi."
 * - "Cohort: 4 CA + 3 NV + 3 OR stores within 50 mi."
 *
 * Returns null when the breakdown is empty so callers can suppress the
 * callout entirely (no degenerate "Cohort:  stores within 0 mi.").
 */
export function formatCohortMakeup(makeup: CohortMakeup): string | null {
  if (makeup.breakdown.length === 0) return null;
  const segments = makeup.breakdown.map((b) => `${b.count} ${b.state}`);
  // Plain ASCII " + " separator - the em-dash rule forbids U+2014 / U+2013
  // anywhere user-facing.
  const joined = segments.join(" + ");
  const miles = Math.max(1, Math.round(makeup.maxMiles));
  return `Cohort: ${joined} stores within ${miles} mi.`;
}
