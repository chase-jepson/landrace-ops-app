"use client";

import { useMemo, useState, type ReactElement } from "react";
import type {
  CategoryStats,
  CohortSummary,
  HomeSummary,
} from "@/lib/compare/report";
import { formatAggregateFromCents } from "@/lib/compare/format";

export interface CategoryBreakdownTableProps {
  home: HomeSummary | undefined;
  cohort: CohortSummary | undefined;
}

type SortKey = "category" | "home_count" | "cohort_count" | "price_index" | "position";

const CATEGORY_LABELS: Record<string, string> = {
  flower: "Flower",
  preroll: "Pre-rolls",
  vape: "Vape",
  concentrate: "Concentrate",
  edible: "Edibles",
  tincture: "Tinctures",
  topical: "Topicals",
  accessory: "Accessories",
  other: "Other",
};

/**
 * PR 5.2 (#176): canonical mg-based categories. These categories are
 * dosed in mg per serving (or mg/mL) rather than disclosing THC as a
 * percent, so rendering "Your avg THC: 11.7%" on them is meaningless
 * junk data. Mirrors api.services.scoring.dimensions.compliance_signals
 * (anything outside _THC_PCT_CATEGORIES). The backend dose_unit flag is
 * the source of truth on live payloads; this set only fires when an
 * older report predates the flag.
 */
const MG_BASED_CATEGORIES: ReadonlySet<string> = new Set([
  "edible",
  "tincture",
  "beverage",
  "capsule",
  "topical",
  "accessory",
  "plant",
]);

/**
 * CategoryBreakdownTable: home vs cohort metrics per product category.
 * Used in the "By category" tab on PaidReportView.
 *
 * Iteration 6: shows what categories the home dispensary leads, lags, or
 * doesn't carry vs the 10 nearest competitors. The UI emphasizes counts +
 * avg price + THC% so the operator can spot opportunities at a glance.
 */
export function CategoryBreakdownTable({
  home,
  cohort,
}: CategoryBreakdownTableProps): ReactElement {
  const homeBreakdown = home?.category_breakdown ?? {};
  const cohortAvg = cohort?.category_avg ?? {};
  const priceIndex = home?.price_index ?? {};
  const [sortKey, setSortKey] = useState<SortKey>("category");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const allCategories = useMemo(() => {
    const seen = Array.from(
      new Set([...Object.keys(homeBreakdown), ...Object.keys(cohortAvg)]),
    );
    seen.sort((a, b) => {
      if (sortKey === "category") {
        const aOrder = Object.keys(CATEGORY_LABELS).indexOf(a);
        const bOrder = Object.keys(CATEGORY_LABELS).indexOf(b);
        const cmp = (aOrder === -1 ? 99 : aOrder) - (bOrder === -1 ? 99 : bOrder);
        return sortDir === "asc" ? cmp : -cmp;
      }
      if (sortKey === "home_count") {
        const cmp =
          (homeBreakdown[a]?.count ?? 0) - (homeBreakdown[b]?.count ?? 0);
        return sortDir === "asc" ? cmp : -cmp;
      }
      if (sortKey === "cohort_count") {
        const cmp =
          (cohortAvg[a]?.avg_count ?? 0) - (cohortAvg[b]?.avg_count ?? 0);
        return sortDir === "asc" ? cmp : -cmp;
      }
      if (sortKey === "price_index") {
        const cmp =
          (priceIndex[a]?.index ?? 0) - (priceIndex[b]?.index ?? 0);
        return sortDir === "asc" ? cmp : -cmp;
      }
      return 0;
    });
    return seen;
  }, [homeBreakdown, cohortAvg, priceIndex, sortKey, sortDir]);

  function toggle(key: SortKey): void {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir(key === "category" ? "asc" : "desc");
    }
  }

  if (allCategories.length === 0) {
    return (
      <p className="text-sm text-text-secondary">
        Category breakdown unavailable for this run.
      </p>
    );
  }

  // Iteration 33: roll-up summary above the table so the operator gets the
  // headline before drilling into rows.
  const rollup = allCategories.reduce(
    (acc, cat) => {
      const homeCount = homeBreakdown[cat]?.count ?? 0;
      const cohortCount = cohortAvg[cat]?.avg_count ?? 0;
      const homePrice = homeBreakdown[cat]?.avg_price_cents ?? null;
      const cohortPrice = cohortAvg[cat]?.avg_price_cents ?? null;
      const pos = computePosition(homeCount, cohortCount, homePrice, cohortPrice);
      acc[pos] = (acc[pos] ?? 0) + 1;
      return acc;
    },
    {} as Record<Position, number>,
  );
  const leaderN = rollup.leader ?? 0;
  const matchN = rollup.match ?? 0;
  const laggingN = rollup.lagging ?? 0;
  const missingN = rollup.missing ?? 0;
  const verdict = buildVerdict(leaderN, matchN, laggingN, missingN);

  return (
    <div className="flex flex-col gap-4" data-testid="category-breakdown">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <SummaryStat label="Leading" value={leaderN} tone="text-mint" />
        <SummaryStat label="On par" value={matchN} tone="text-text-primary" />
        <SummaryStat label="Lagging" value={laggingN} tone="text-text-secondary" />
        <SummaryStat label="Not carried" value={missingN} tone="text-text-secondary" />
      </div>
      {verdict ? (
        <p className="text-sm leading-6 text-text-primary">{verdict}</p>
      ) : null}
      <div className="overflow-x-clip isolate">
      <table className="w-full text-sm leading-6 text-text-primary">
        <thead className="sticky top-[6.5rem] z-[var(--z-sticky-table)] bg-bg-base">
          <tr className="text-left text-xs leading-5 text-text-secondary [&_th]:bg-bg-base">
            <SortHeader
              label="Category"
              sortKey="category"
              currentKey={sortKey}
              dir={sortDir}
              onClick={toggle}
            />
            <SortHeader
              label="Your SKUs"
              sortKey="home_count"
              currentKey={sortKey}
              dir={sortDir}
              onClick={toggle}
              tooltip="Number of SKUs you carry in this category."
            />
            <SortHeader
              label="Cohort avg SKUs"
              sortKey="cohort_count"
              currentKey={sortKey}
              dir={sortDir}
              onClick={toggle}
              tooltip="Average number of SKUs per cohort store in this category. Extreme outliers ignored."
            />
            <th scope="col" className="pb-2 pr-4" title="Average price across your SKUs in this category. Extreme outliers ignored.">Your avg price</th>
            <th scope="col" className="pb-2 pr-4" title="Average price across cohort SKUs in this category. Extreme outliers ignored.">Cohort avg price</th>
            <SortHeader
              label="Price index"
              sortKey="price_index"
              currentKey={sortKey}
              dir={sortDir}
              onClick={toggle}
              tooltip="100 = parity with cohort. Above 100 means you charge more than the cohort median; below 100 means you're cheaper."
            />
            <th scope="col" className="pb-2 pr-4" title="Average THC% across your SKUs that disclose it. Products without THC% data are excluded.">Your avg THC</th>
            <th scope="col" className="pb-2 pr-4" title="Average THC% across cohort SKUs that disclose it. Products without THC% data are excluded.">Cohort avg THC</th>
            <th scope="col" className="pb-2 pr-4" title="Number of distinct brands you carry in this category.">Your brands</th>
            <th scope="col" className="pb-2 pr-4" title="Number of distinct brands carried by the median cohort store in this category.">Cohort brands</th>
            <th scope="col" className="pb-2 pr-4" title="Leader = you're significantly above cohort. On par = roughly even. Behind = below cohort.">Position</th>
          </tr>
        </thead>
        <tbody>
          {allCategories.map((cat) => {
            const homeStats = homeBreakdown[cat];
            const cohortStats = cohortAvg[cat];
            const homeCount = homeStats?.count ?? 0;
            const cohortCount = cohortStats?.avg_count ?? 0;
            const homePrice = homeStats?.avg_price_cents ?? null;
            const cohortPrice = cohortStats?.avg_price_cents ?? null;
            // PR 5.2 (#176): mg-based categories (edibles, tinctures,
            // beverages, capsules) measure potency in mg per serving, NOT
            // a percent. Rendering "Your avg THC: 11.7%" on edibles is
            // junk data. The backend now flags dose_unit; the FE
            // suppresses the THC% number for "mg" categories. Fall back
            // to the canonical mg-based set for legacy payloads that
            // predate the flag.
            const isMgCategory =
              (homeStats?.dose_unit ?? cohortStats?.dose_unit) === "mg" ||
              MG_BASED_CATEGORIES.has(cat);
            const homeThc = isMgCategory ? null : homeStats?.avg_thc_pct ?? null;
            const cohortThc = isMgCategory
              ? null
              : cohortStats?.avg_thc_pct ?? null;
            // PR 5.4 (#259): below-floor THC% data-quality flag rendered
            // as a small warning icon next to the home THC number.
            const homeFlags = homeStats?.data_quality_flags ?? [];
            const thcBelowFloor = homeFlags.some((flag) =>
              flag.endsWith("_thc_below_floor"),
            );
            const homeBrands = homeStats?.brand_count ?? null;
            const cohortBrands = cohortStats?.avg_brand_count ?? null;
            const position = computePosition(
              homeCount,
              cohortCount,
              homePrice,
              cohortPrice,
            );
            return (
              <tr key={cat} className="border-t border-border align-top">
                <td className="py-3 pr-4 font-medium">
                  {CATEGORY_LABELS[cat] ?? cat}
                </td>
                <td className="py-3 pr-4 tabular-nums">
                  {homeCount > 0 ? homeCount.toLocaleString() : (
                    <span className="text-text-secondary">-</span>
                  )}
                </td>
                <td className="py-3 pr-4 tabular-nums text-text-secondary">
                  {cohortCount > 0 ? cohortCount.toLocaleString() : "-"}
                </td>
                <td className="py-3 pr-4 tabular-nums">
                  {homePrice ? formatCents(homePrice) : (
                    <span className="text-text-secondary">-</span>
                  )}
                </td>
                <td className="py-3 pr-4 tabular-nums text-text-secondary">
                  {cohortPrice ? formatCents(cohortPrice) : "-"}
                </td>
                <td className="py-3 pr-4">
                  <PriceIndexCell entry={priceIndex[cat]} />
                </td>
                <td
                  className="py-3 pr-4 tabular-nums"
                  data-testid={`thc-home-${cat}`}
                >
                  {isMgCategory ? (
                    <span
                      className="text-text-secondary"
                      title="Edibles, tinctures, beverages, and capsules are dosed in mg per serving, not THC%."
                    >
                      n/a (mg)
                    </span>
                  ) : homeThc ? (
                    <span className="inline-flex items-center gap-1">
                      <span>{`${homeThc.toFixed(1)}%`}</span>
                      {thcBelowFloor ? (
                        <span
                          className="inline-flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-warn/15 px-1 text-[10px] font-semibold leading-none text-warn"
                          aria-label={`Average ${cat} THC% sits below typical sub-form floors`}
                          title={`Average sits below typical ${cat} sub-form floors - verify category mapping or COA reporting (Total THC vs raw cannabinoid sum).`}
                          data-testid={`thc-below-floor-${cat}`}
                        >
                          !
                        </span>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-text-secondary">-</span>
                  )}
                </td>
                <td
                  className="py-3 pr-4 tabular-nums text-text-secondary"
                  data-testid={`thc-cohort-${cat}`}
                >
                  {isMgCategory
                    ? "n/a (mg)"
                    : cohortThc
                    ? `${cohortThc.toFixed(1)}%`
                    : "-"}
                </td>
                <td
                  className={`py-3 pr-4 tabular-nums ${
                    homeBrands && cohortBrands && homeBrands > cohortBrands
                      ? "text-mint"
                      : ""
                  }`}
                >
                  {homeBrands ? homeBrands.toLocaleString() : (
                    <span className="text-text-secondary">-</span>
                  )}
                </td>
                <td className="py-3 pr-4 tabular-nums text-text-secondary">
                  {cohortBrands ? cohortBrands.toLocaleString() : "-"}
                </td>
                <td className="py-3 pr-4">
                  <PositionBadge position={position} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      </div>
    </div>
  );
}

function SummaryStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}): ReactElement {
  return (
    <div className="rounded-[var(--radius-input)] border border-border bg-bg-elevated px-3 py-2">
      <div className="text-xs leading-5 text-text-secondary">{label}</div>
      <div className={`text-lg leading-7 tabular-nums ${tone}`}>{value}</div>
    </div>
  );
}

function buildVerdict(
  leader: number,
  match: number,
  lagging: number,
  missing: number,
): string | null {
  const total = leader + match + lagging + missing;
  if (total === 0) return null;
  if (leader >= total / 2) {
    return `You lead the cohort in ${leader} of ${total} categories.`;
  }
  if (missing >= 2) {
    return `${missing} categories competitors carry are absent from your menu - distributor outreach opportunity.`;
  }
  if (lagging >= total / 2) {
    return `${lagging} of ${total} categories are under-stocked vs the cohort - consider broadening selection.`;
  }
  return `Mixed: leading in ${leader}, on par in ${match}, lagging in ${lagging}, not carrying ${missing}.`;
}

type Position = "leader" | "match" | "lagging" | "missing";

function computePosition(
  homeCount: number,
  cohortCount: number,
  homePrice: number | null,
  cohortPrice: number | null,
): Position {
  if (homeCount === 0 && cohortCount > 0) return "missing";
  if (cohortCount === 0) return "match";
  const countRatio = homeCount / cohortCount;
  if (countRatio < 0.5) return "lagging";
  if (countRatio > 1.5) return "leader";
  // Counts roughly even; check pricing as a tiebreaker.
  if (homePrice && cohortPrice) {
    const priceRatio = homePrice / cohortPrice;
    if (priceRatio > 1.15) return "lagging";
  }
  return "match";
}

function SortHeader({
  label,
  sortKey,
  currentKey,
  dir,
  onClick,
  tooltip,
}: {
  label: string;
  sortKey: SortKey;
  currentKey: SortKey;
  dir: "asc" | "desc";
  onClick: (key: SortKey) => void;
  tooltip?: string;
}): ReactElement {
  const arrow = currentKey === sortKey ? (dir === "asc" ? " ^" : " v") : "";
  return (
    <th scope="col" className="pb-2 pr-4" title={tooltip}>
      <button
        type="button"
        onClick={() => onClick(sortKey)}
        className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
      >
        {label}
        {arrow}
      </button>
    </th>
  );
}

function PriceIndexCell({
  entry,
}: {
  entry?: {
    home_avg_cents: number;
    cohort_avg_cents: number;
    index: number;
    position: "over" | "under" | "at";
  };
}): ReactElement {
  if (!entry) return <span className="text-text-secondary">-</span>;
  const tone =
    entry.position === "under"
      ? "text-mint"
      : entry.position === "over"
      ? "text-text-secondary"
      : "text-text-primary";
  const delta = entry.index - 100;
  const arrow = delta > 0 ? "+" : "";
  return (
    <span className={`tabular-nums ${tone}`} title={`Cohort = 100`}>
      {entry.index}
      <span className="text-text-secondary"> ({arrow}{delta}%)</span>
    </span>
  );
}

function PositionBadge({ position }: { position: Position }): ReactElement {
  const meta = POSITION_META[position];
  return (
    <span
      className={`inline-block rounded-[var(--radius-pill)] px-2 py-0.5 text-xs leading-5 ${meta.tone}`}
    >
      {meta.label}
    </span>
  );
}

const POSITION_META: Record<
  Position,
  { label: string; tone: string }
> = {
  leader: { label: "Leader", tone: "bg-mint-soft text-mint" },
  match: { label: "On par", tone: "bg-bg-elevated text-text-primary" },
  lagging: { label: "Lagging", tone: "bg-bg-elevated text-text-secondary" },
  missing: { label: "Not carried", tone: "bg-bg-elevated text-text-secondary" },
};

const formatCents = formatAggregateFromCents;
