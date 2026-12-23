import type { ReactElement } from "react";
import {
  formatScore,
  type LeaderboardRow,
} from "@/lib/compare/report";

export interface TopThreeCompareProps {
  leaderboard: LeaderboardRow[];
  homeName?: string;
  homeScore?: number;
  homeProductCount?: number;
}

/**
 * TopThreeCompare: side-by-side mini-scorecards for the home dispensary
 * + the 3 highest-scoring cohort competitors. Each card shows score,
 * product count, top brand, and SKU gap.
 *
 * Iteration 50 (#46 follow-on): the leaderboard table is detailed but
 * dense. This 4-card strip gives a glanceable "who's doing best" view
 * for the operator who wants the quick comparison.
 */
export function TopThreeCompare({
  leaderboard,
  homeName,
  homeScore,
  homeProductCount,
}: TopThreeCompareProps): ReactElement | null {
  if (leaderboard.length === 0) return null;
  const top3 = [...leaderboard]
    .filter((r) => typeof r.overall_score === "number")
    .sort((a, b) => (b.overall_score ?? 0) - (a.overall_score ?? 0))
    .slice(0, 3);
  if (top3.length === 0) return null;

  const homeCard = (
    <Card
      key="home"
      isHome
      name={homeName ?? "Your store"}
      score={homeScore ?? 0}
      productCount={homeProductCount ?? 0}
      topBrand={null}
    />
  );

  return (
    <section
      className="flex flex-col gap-3"
      data-testid="top-three-compare"
      aria-label="Top 3 competitors at a glance"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          You vs the top 3
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Highest-scoring competitors in your cohort, side by side with you.
        </p>
      </header>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
        {homeCard}
        {top3.map((row, i) => {
          const topBrand = (row.top_brands?.[0]?.brand) ?? null;
          return (
            <Card
              key={row.id ?? `top-${i}`}
              name={row.name}
              score={row.overall_score ?? 0}
              productCount={row.product_count ?? 0}
              topBrand={topBrand}
            />
          );
        })}
      </div>
    </section>
  );
}

function Card({
  isHome = false,
  name,
  score,
  productCount,
  topBrand,
}: {
  isHome?: boolean;
  name: string;
  score: number;
  productCount: number;
  topBrand: string | null;
}): ReactElement {
  return (
    <article
      className={`flex flex-col gap-2 rounded-[var(--radius-card)] border p-4 ${
        isHome
          ? "border-mint/40 bg-mint-soft"
          : "border-border bg-bg-elevated"
      }`}
      aria-label={isHome ? `${name} (your store)` : name}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs leading-5 uppercase tracking-wide text-text-secondary">
          {isHome ? "You" : "Competitor"}
        </span>
        <span className={`text-xs leading-5 font-medium tabular-nums ${isHome ? "text-mint" : "text-text-primary"}`}>
          {formatScore(score)}
        </span>
      </div>
      <h4 className="text-sm font-semibold leading-6 text-text-primary line-clamp-2">
        {name}
      </h4>
      <dl className="flex flex-col gap-1 text-xs leading-5 text-text-secondary">
        <div className="flex justify-between">
          <dt>SKUs</dt>
          <dd className="text-text-primary tabular-nums">
            {productCount.toLocaleString()}
          </dd>
        </div>
        {topBrand ? (
          <div className="flex justify-between">
            <dt>Top brand</dt>
            <dd className="text-text-primary truncate" title={topBrand}>
              {topBrand}
            </dd>
          </div>
        ) : null}
      </dl>
    </article>
  );
}
