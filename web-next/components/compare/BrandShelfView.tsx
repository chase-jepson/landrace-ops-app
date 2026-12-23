import type { ReactElement } from "react";
import type {
  CohortBrandCarryRow,
  HomeSummary,
  LeaderboardRow,
} from "@/lib/compare/report";

export interface BrandShelfViewProps {
  home: HomeSummary | undefined;
  leaderboard: LeaderboardRow[];
  /**
   * PR 5.4 (#239): cohort-wide brand carry matrix (top-10 brands by
   * cohort penetration with home SKU counts). Renders as a compact
   * defensive-vs-offensive table below the existing brand panels.
   * Optional - older reports predate the extras payload.
   */
  cohortBrandCarry?: CohortBrandCarryRow[];
}

/**
 * BrandShelfView: side-by-side view of the home top brands vs the union of
 * cohort top brands. Highlights brands the cohort carries that the home
 * does not — actionable distributor outreach for the operator.
 *
 * Iteration 8 (#46 follow-on): brand gap analysis. Pulls top_brands from
 * each leaderboard row + home_summary; no LLM required.
 */
export function BrandShelfView({
  home,
  leaderboard,
  cohortBrandCarry,
}: BrandShelfViewProps): ReactElement {
  const homeBrandSet = new Set(
    (home?.top_brands ?? []).map((b) => b.brand.toLowerCase()),
  );
  const cohortBrandCounts = new Map<string, number>();
  const cohortBrandDisplay = new Map<string, string>();
  for (const row of leaderboard) {
    for (const tb of row.top_brands ?? []) {
      const key = tb.brand.toLowerCase();
      cohortBrandCounts.set(key, (cohortBrandCounts.get(key) ?? 0) + 1);
      if (!cohortBrandDisplay.has(key)) {
        cohortBrandDisplay.set(key, tb.brand);
      }
    }
  }
  const cohortSize = leaderboard.length || 1;
  const widelyCarried = Array.from(cohortBrandCounts.entries())
    .filter(([, n]) => n >= Math.ceil(cohortSize / 2))
    .map(([key, n]) => ({
      key,
      label: cohortBrandDisplay.get(key) ?? key,
      penetration: Math.round((100 * n) / cohortSize),
      missing_at_home: !homeBrandSet.has(key),
    }))
    .sort((a, b) => b.penetration - a.penetration);

  // Heatmap: every cohort brand x every competitor row. A cell renders
  // filled when that competitor's top_brands list includes the brand.
  // Caps at 15 brands x N competitors so the matrix stays readable.
  const heatmapBrands = widelyCarried.slice(0, 15);
  const heatmapData = heatmapBrands.map((b) => ({
    label: b.label,
    key: b.key,
    missingAtHome: b.missing_at_home,
    cells: leaderboard.map((row) => {
      const has = (row.top_brands ?? []).some(
        (tb) => tb.brand.toLowerCase() === b.key,
      );
      return { name: row.name, has };
    }),
  }));

  return (
    <div className="flex flex-col gap-6" data-testid="brand-shelf">
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-text-primary">Your shelf</h3>
          {(home?.top_brands ?? []).length === 0 ? (
            <p className="text-sm text-text-secondary">
              No brand attribution on the home menu yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {(home?.top_brands ?? []).slice(0, 10).map((tb) => (
                <li
                  key={tb.brand}
                  className="flex items-center justify-between rounded-[var(--radius-input)] border border-border bg-bg-elevated px-3 py-2"
                >
                  <span className="text-sm text-text-primary">{tb.brand}</span>
                  <span className="text-xs leading-5 text-text-secondary tabular-nums">
                    {tb.count} SKUs
                    {/*
                      Issue #323: surface the brand's strongest category
                      share inline so '5 SKUs' reads with its context -
                      'Sample Brand 5 SKUs (50% of preroll)' -
                      not just an absolute count. Optional because some
                      payloads (legacy reports, brands with no category
                      attribution) won't carry it.
                    */}
                    {typeof tb.top_category_share_pct === "number" &&
                    tb.top_category ? (
                      <span className="text-text-secondary">
                        {" "}
                        ({Math.round(tb.top_category_share_pct)}% of{" "}
                        {tb.top_category})
                      </span>
                    ) : null}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Brands cohort carries
          </h3>
          {widelyCarried.length === 0 ? (
            <p className="text-sm text-text-secondary">
              Cohort top brands not yet computed.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {widelyCarried.slice(0, 10).map((b) => (
                <li
                  key={b.key}
                  className="flex items-center justify-between rounded-[var(--radius-input)] border border-border bg-bg-elevated px-3 py-2"
                >
                  <span className="text-sm text-text-primary">{b.label}</span>
                  <div className="flex items-center gap-2">
                    <span className="text-xs leading-5 text-text-secondary tabular-nums">
                      {b.penetration}% of cohort
                    </span>
                    {b.missing_at_home ? (
                      <span
                        className="rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-xs text-mint"
                        title={`This menu does not carry ${b.label}, but ${b.penetration}% of the cohort does.`}
                      >
                        Gap
                      </span>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {cohortBrandCarry && cohortBrandCarry.length > 0 ? (
        <section
          className="flex flex-col gap-3"
          data-testid="cohort-brand-carry"
          aria-label="Cohort brand carry matrix"
        >
          <h3 className="text-sm font-semibold text-text-primary">
            Brand carry matrix - top {cohortBrandCarry.length}
          </h3>
          <p className="text-xs leading-5 text-text-secondary">
            Top brands the cohort carries broadly with your SKU count next
            to each. Rows with zero are offensive gaps (cohort carries it,
            you don&apos;t); rows where you sit at or above the cohort
            store count are defensive moats.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm leading-6">
              <thead>
                <tr className="text-left text-xs leading-5 text-text-secondary">
                  <th scope="col" className="pb-2 pr-4">Brand</th>
                  <th scope="col" className="pb-2 pr-4 tabular-nums">
                    Cohort carry rate
                  </th>
                  <th scope="col" className="pb-2 pr-4 tabular-nums">
                    Cohort SKU depth
                  </th>
                  <th scope="col" className="pb-2 pr-4 tabular-nums">
                    Your SKUs
                  </th>
                </tr>
              </thead>
              <tbody>
                {cohortBrandCarry.map((row) => {
                  const isGap = row.home_sku_count === 0;
                  return (
                    <tr
                      key={row.brand}
                      className="border-t border-border align-top"
                    >
                      <td className="py-2 pr-4 text-text-primary">
                        <span className="flex items-center gap-2">
                          {row.brand}
                          {isGap ? (
                            <span
                              className="rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-xs text-mint"
                              title={`You don't carry ${row.brand}; ${row.cohort_carry_pct.toFixed(0)}% of cohort stores do.`}
                            >
                              Gap
                            </span>
                          ) : null}
                        </span>
                      </td>
                      <td className="py-2 pr-4 tabular-nums text-text-secondary">
                        {row.cohort_carry_pct.toFixed(0)}%{" "}
                        <span className="text-text-muted">
                          ({row.cohort_store_count} stores)
                        </span>
                      </td>
                      <td className="py-2 pr-4 tabular-nums text-text-secondary">
                        {row.cohort_total_skus.toLocaleString()}
                      </td>
                      <td
                        className={`py-2 pr-4 tabular-nums ${
                          isGap ? "text-text-secondary" : "text-text-primary"
                        }`}
                      >
                        {row.home_sku_count.toLocaleString()}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      {heatmapData.length > 0 && leaderboard.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Who carries what
          </h3>
          <p className="text-xs leading-5 text-text-secondary">
            Filled cells show the brand appears in that competitor&apos;s top-5
            SKU count. A row of empty cells next to a brand badge means it&apos;s
            available but undercarried at most stores in this market.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs leading-5">
              <thead>
                <tr className="text-left text-text-secondary align-bottom">
                  <th scope="col" className="pb-2 pr-2">Brand</th>
                  {leaderboard.map((row, i) => {
                    const lines = stackName(row.name);
                    return (
                      <th
                        key={row.id ?? `c${i}`}
                        scope="col"
                        className="px-1 pb-2 text-center align-bottom font-normal text-[10px] leading-3 tabular-nums text-text-secondary"
                        title={row.name}
                      >
                        <span className="block whitespace-nowrap">
                          {lines[0]}
                        </span>
                        {lines[1] ? (
                          <span className="block whitespace-nowrap">
                            {lines[1]}
                          </span>
                        ) : null}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {heatmapData.map((b) => (
                  <tr key={b.key} className="border-t border-border">
                    <td className="py-2 pr-2 text-text-primary">
                      <span className="flex items-center gap-2">
                        {b.label}
                        {b.missingAtHome ? (
                          <span
                            className="rounded-[var(--radius-pill)] bg-mint-soft px-1.5 py-0.5 text-[10px] text-mint"
                            title={`Not carried at home; appears in ${b.cells.filter((c) => c.has).length} of ${leaderboard.length} cohort menus.`}
                          >
                            Gap
                          </span>
                        ) : null}
                      </span>
                    </td>
                    {b.cells.map((cell, j) => (
                      <td
                        key={j}
                        className="px-1 py-2 text-center"
                        title={`${b.label} at ${cell.name}: ${cell.has ? "carries" : "no top-5 placement"}`}
                      >
                        <span
                          className={`inline-block h-3 w-3 rounded-[var(--radius-pill)] ${
                            cell.has ? "bg-mint" : "bg-bg-elevated border border-border"
                          }`}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}

/**
 * Split a dispensary name across at most two lines for the brand-matrix
 * column header. Tries to find a natural midpoint break. Truncates with
 * ellipsis when a single chunk exceeds the available width. Issue #121.
 */
function stackName(name: string): [string, string?] {
  const cleaned = (name ?? "").trim();
  if (!cleaned) return ["-"];
  const tokens = cleaned.split(/\s+/);
  if (tokens.length === 1) {
    if (cleaned.length <= 12) return [cleaned];
    return [cleaned.slice(0, 11) + "..."];
  }
  // Find a midpoint split that balances the two lines on character count.
  let best = tokens.length;
  let bestDiff = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const left = tokens.slice(0, i).join(" ");
    const right = tokens.slice(i).join(" ");
    const diff = Math.abs(left.length - right.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = i;
    }
  }
  const line1 = tokens.slice(0, best).join(" ");
  const line2 = tokens.slice(best).join(" ");
  return [truncate(line1, 14), truncate(line2, 14)];
}

function truncate(s: string, max: number): string {
  if (s.length <= max) return s;
  return s.slice(0, max - 1) + "...";
}
