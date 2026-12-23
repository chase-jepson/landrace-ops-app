import type { ReactElement } from "react";
import type {
  CohortSummary,
  HomeSummary,
  LeaderboardRow,
} from "@/lib/compare/report";

export interface YourMoatsProps {
  home: HomeSummary | undefined;
  cohort: CohortSummary | undefined;
  leaderboard: LeaderboardRow[];
}

function titleCase(input: string): string {
  return input
    .split(/\s+/)
    .map((word) =>
      word.length === 0 ? word : word[0].toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join(" ");
}

/**
 * YourMoats: surfaces what's defensible about the home dispensary's
 * menu that competitors don't have. Counts:
 *
 *  - brands home carries that no competitor in the cohort carries
 *  - categories where home's product count >= cohort max
 *  - SKU count advantage vs the leader
 *
 * Iteration 47 (#46 follow-on): every report up to now has been
 * "what's wrong + what to fix." This is "what's working - hold the
 * line on these." Operators need both halves; otherwise the report
 * reads like an indictment instead of a strategic brief.
 */
export function YourMoats({
  home,
  cohort,
  leaderboard,
}: YourMoatsProps): ReactElement | null {
  // Build cohort brand set from leaderboard top_brands.
  const cohortBrandSet = new Set<string>();
  for (const row of leaderboard) {
    for (const tb of row.top_brands ?? []) {
      cohortBrandSet.add(tb.brand.toLowerCase());
    }
  }
  const homeBrands = home?.top_brands ?? [];
  const exclusiveBrands = homeBrands.filter(
    (tb) => !cohortBrandSet.has(tb.brand.toLowerCase()),
  );

  // Categories where home count >= cohort max.
  const cb = home?.category_breakdown ?? {};
  const cohortAvg = cohort?.category_avg ?? {};
  const dominantCategories: { category: string; homeCount: number; cohortAvg: number }[] = [];
  for (const [cat, stats] of Object.entries(cb)) {
    const home_count = stats.count ?? 0;
    const cohort_avg_count = cohortAvg[cat]?.avg_count ?? 0;
    if (cohort_avg_count > 0 && home_count >= cohort_avg_count * 1.5) {
      dominantCategories.push({
        category: cat,
        homeCount: home_count,
        cohortAvg: cohort_avg_count,
      });
    }
  }
  dominantCategories.sort((a, b) => b.homeCount / b.cohortAvg - a.homeCount / a.cohortAvg);

  // SKU count vs leader.
  const homeCount = home?.product_count ?? 0;
  const cohortMax = cohort?.max_product_count ?? 0;
  const leaderboardMax = Math.max(
    0,
    ...leaderboard.map((r) => r.product_count ?? 0),
  );
  const realCohortMax = Math.max(cohortMax, leaderboardMax);
  const skuLead = homeCount - realCohortMax;

  const hasMoats =
    exclusiveBrands.length > 0 ||
    dominantCategories.length > 0 ||
    skuLead > 0;
  if (!hasMoats) return null;

  return (
    <section
      className="flex flex-col gap-3"
      data-testid="your-moats"
      aria-label="Your competitive moats"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Your competitive moats
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          What&apos;s defensible about your menu today. Hold the line on these
          while you close the gaps in the action plan.
        </p>
      </header>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {skuLead > 0 ? (
          <li className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-mint/30 bg-mint-soft p-4">
            <span className="text-xs leading-5 text-mint uppercase tracking-wide">
              SKU lead
            </span>
            <span className="text-2xl leading-7 font-semibold tabular-nums text-text-primary">
              +{skuLead.toLocaleString()}
            </span>
            <span className="text-xs leading-5 text-text-secondary">
              more SKUs than the deepest cohort competitor (
              {realCohortMax.toLocaleString()}). Breadth keeps shoppers
              browsing your menu first.
            </span>
          </li>
        ) : null}
        {exclusiveBrands.length > 0 ? (
          <li className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-mint/30 bg-mint-soft p-4">
            <span className="text-xs leading-5 text-mint uppercase tracking-wide">
              Exclusive brands
            </span>
            <span className="text-2xl leading-7 font-semibold tabular-nums text-text-primary">
              {exclusiveBrands.length}
            </span>
            <span className="text-xs leading-5 text-text-secondary">
              {exclusiveBrands.length === 1 ? "Brand" : "Brands"} no competitor
              in your top-5 carries:{" "}
              {exclusiveBrands
                .slice(0, 3)
                .map((b) => b.brand)
                .join(", ")}
              {exclusiveBrands.length > 3
                ? ` (+${exclusiveBrands.length - 3} more)`
                : ""}
              . Promote them as destination listings.
            </span>
          </li>
        ) : null}
        {dominantCategories.length > 0 ? (
          <li className="flex flex-col gap-1 rounded-[var(--radius-card)] border border-mint/30 bg-mint-soft p-4">
            <span className="text-xs leading-5 text-mint uppercase tracking-wide">
              Category leadership
            </span>
            <span className="text-2xl leading-7 font-semibold tabular-nums text-text-primary">
              {dominantCategories.length}
            </span>
            <span className="text-xs leading-5 text-text-secondary">
              {dominantCategories.length === 1 ? "Category" : "Categories"}{" "}
              where you carry 1.5x+ the cohort average:{" "}
              {dominantCategories
                .slice(0, 5)
                .map((c) => titleCase(c.category))
                .join(", ")}
              {dominantCategories.length > 5
                ? ` (+${dominantCategories.length - 5} more)`
                : ""}
              . Defend with cohort-aware pricing.
            </span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}
