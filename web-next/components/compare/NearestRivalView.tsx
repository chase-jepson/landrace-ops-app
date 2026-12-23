"use client";

import type { ReactElement, ReactNode } from "react";
import { formatScore } from "@/lib/compare/report";
import type {
  HomeSummary,
  LeaderboardRow,
} from "@/lib/compare/report";

export interface NearestRivalViewProps {
  home: HomeSummary | undefined;
  homeName: string;
  homeScore: number;
  leaderboard: LeaderboardRow[];
}

/**
 * Iter 58 - head-to-head comparison vs the single closest competitor.
 *
 * Operators want to know "how do I stack up against [the dispensary
 * across the street]?". This panel pulls the nearest leaderboard row
 * by miles and renders a side-by-side scorecard + per-category SKU
 * comparison.
 *
 * Iter Wave-1 (#113): collapsed the 3-card stat row into 2 dispensary
 * cards (YOU + RIVAL). Each card carries Score, SKUs, Top brand. Deltas
 * live only on the YOU card so we don't double-count the comparison.
 */
export function NearestRivalView({
  home,
  homeName,
  homeScore,
  leaderboard,
}: NearestRivalViewProps): ReactElement | null {
  const candidates = leaderboard.filter(
    (r) => typeof r.miles === "number" && (r.product_count ?? 0) > 0,
  );
  if (candidates.length === 0) return null;
  const rival = [...candidates].sort(
    (a, b) => (a.miles ?? Infinity) - (b.miles ?? Infinity),
  )[0];
  if (!rival) return null;

  const homeProductCount = home?.product_count ?? 0;
  const rivalProductCount = rival.product_count ?? 0;
  const skuLead = homeProductCount - rivalProductCount;

  // Build category-by-category rows: count, avg price, brand count.
  const homeCats = home?.category_breakdown ?? {};
  const rivalCats = rival.category_breakdown ?? {};
  const cats = Array.from(
    new Set([...Object.keys(homeCats), ...Object.keys(rivalCats)]),
  ).sort((a, b) => {
    const aHome = homeCats[a]?.count ?? 0;
    const bHome = homeCats[b]?.count ?? 0;
    return bHome - aHome;
  });

  if (cats.length === 0) return null;

  const rivalScore = rival.overall_score;
  const scoreDelta =
    typeof rivalScore === "number" ? homeScore - rivalScore : null;

  const homeTopBrand = pickTopBrand(home?.top_brands);
  const rivalTopBrand = pickTopBrand(rival.top_brands);

  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="nearest-rival-view"
    >
      <header className="flex flex-col gap-1">
        <h2 className="text-base leading-6 font-semibold text-text-primary">
          You vs your closest competitor
        </h2>
        <p className="text-xs leading-5 text-text-secondary">
          {rival.name}
          {typeof rival.miles === "number"
            ? ` is ${rival.miles.toFixed(1)} miles away`
            : ""}
          . The single closest dispensary - probably the one your shoppers
          comparison-shop against.
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <DispensaryCard
          tone="home"
          tag="You"
          name={homeName}
          rows={[
            {
              label: "Score",
              value: formatScore(homeScore),
              delta:
                scoreDelta !== null
                  ? `${scoreDelta >= 0 ? "+" : ""}${scoreDelta.toFixed(1)} vs them`
                  : null,
              deltaPositive: scoreDelta !== null ? scoreDelta >= 0 : null,
            },
            {
              label: "SKUs",
              value: homeProductCount.toLocaleString(),
              delta: `${skuLead >= 0 ? "+" : ""}${skuLead.toLocaleString()}`,
              deltaPositive: skuLead >= 0,
            },
            {
              label: "Top brand",
              value: homeTopBrand,
              delta: null,
              deltaPositive: null,
            },
          ]}
        />
        <DispensaryCard
          tone="rival"
          tag="Rival"
          name={rival.name}
          subtitle={
            typeof rival.miles === "number"
              ? `${rival.miles.toFixed(1)} mi apart`
              : null
          }
          rows={[
            {
              label: "Score",
              value:
                typeof rivalScore === "number" ? formatScore(rivalScore) : "n/a",
              delta: null,
              deltaPositive: null,
            },
            {
              label: "SKUs",
              value: rivalProductCount.toLocaleString(),
              delta: null,
              deltaPositive: null,
            },
            {
              label: "Top brand",
              value: rivalTopBrand,
              delta: null,
              deltaPositive: null,
            },
          ]}
        />
      </div>

      <div className="overflow-x-clip">
        <table className="w-full border-collapse text-sm" data-testid="rival-cat-table">
          <thead className="sticky top-[6.5rem] z-[var(--z-sticky-table)] bg-bg-elevated isolate">
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-secondary">
              <th className="bg-bg-elevated py-2 pr-4 font-medium">Category</th>
              <th className="bg-bg-elevated py-2 px-3 font-medium">You</th>
              <th className="bg-bg-elevated py-2 px-3 font-medium">{rival.name}</th>
              <th className="bg-bg-elevated py-2 pl-3 font-medium">Gap</th>
            </tr>
          </thead>
          <tbody>
            {cats.slice(0, 8).map((cat) => {
              const h = homeCats[cat];
              const r = rivalCats[cat];
              const hCount = h?.count ?? 0;
              const rCount = r?.count ?? 0;
              const gap = hCount - rCount;
              return (
                <tr key={cat} className="border-b border-border/50">
                  <td className="py-2 pr-4 capitalize text-text-primary">
                    {cat}
                  </td>
                  <td className="py-2 px-3 tabular-nums text-text-primary">
                    {hCount.toLocaleString()}
                  </td>
                  <td className="py-2 px-3 tabular-nums text-text-secondary">
                    {rCount.toLocaleString()}
                  </td>
                  <td
                    className={`py-2 pl-3 tabular-nums ${
                      gap > 0 ? "text-mint" : gap < 0 ? "text-text-secondary" : "text-text-secondary"
                    }`}
                  >
                    {gap >= 0 ? "+" : ""}
                    {gap.toLocaleString()}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function pickTopBrand(
  brands: Array<{ brand: string; count?: number }> | null | undefined,
): string {
  if (!brands || brands.length === 0) return "-";
  const sorted = [...brands].sort((a, b) => (b.count ?? 0) - (a.count ?? 0));
  return sorted[0]?.brand ?? "-";
}

interface CardRow {
  label: string;
  value: ReactNode;
  delta: string | null;
  deltaPositive: boolean | null;
}

interface DispensaryCardProps {
  tone: "home" | "rival";
  tag: string;
  name: string;
  subtitle?: string | null;
  rows: CardRow[];
}

function DispensaryCard({
  tone,
  tag,
  name,
  subtitle,
  rows,
}: DispensaryCardProps): ReactElement {
  const tagClasses =
    tone === "home"
      ? "bg-mint-soft text-mint"
      : "bg-bg-base text-text-secondary border border-border";
  return (
    <div
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-base p-4"
      data-testid={`dispensary-card-${tone}`}
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${tagClasses}`}
          >
            {tag}
          </span>
          {subtitle ? (
            <span className="text-xs leading-5 tabular-nums text-text-secondary">
              {subtitle}
            </span>
          ) : null}
        </div>
        <h3 className="text-sm leading-5 font-semibold text-text-primary">
          {name}
        </h3>
      </div>
      <dl className="grid grid-cols-3 gap-3 text-sm">
        {rows.map((row) => (
          <div key={row.label} className="flex flex-col gap-0.5">
            <dt className="text-[10px] uppercase tracking-wide text-text-secondary">
              {row.label}
            </dt>
            <dd className="font-semibold tabular-nums text-text-primary">
              {row.value}
            </dd>
            {row.delta ? (
              <span
                className={`text-[11px] tabular-nums ${
                  row.deltaPositive === true
                    ? "text-mint"
                    : row.deltaPositive === false
                      ? "text-text-secondary"
                      : "text-text-secondary"
                }`}
              >
                {row.delta}
              </span>
            ) : null}
          </div>
        ))}
      </dl>
    </div>
  );
}
