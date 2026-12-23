"use client";

import { Fragment, useMemo, useState, type ReactElement } from "react";
import {
  formatScore,
  rankLabel,
  type CategoryStats,
  type HomeSummary,
  type LeaderboardRow,
} from "@/lib/compare/report";
import { formatAggregateFromCents } from "@/lib/compare/format";

type SortKey = "rank" | "name" | "miles" | "overall_score" | "product_count";

/**
 * Issue #327: turn the persisted enum slug into the badge label.
 * Editorial keys map 1:1 to the migration's check constraint so the
 * type system guarantees coverage.
 */
type TradeAreaType = NonNullable<LeaderboardRow["trade_area_type"]>;

function tradeAreaLabelFor(value: TradeAreaType): string {
  switch (value) {
    case "urban":
      return "Urban";
    case "suburban_arterial":
      return "Suburban arterial";
    case "corridor":
      return "Corridor";
    case "tourism":
      return "Tourism";
  }
}

function tradeAreaTitleFor(value: TradeAreaType): string {
  switch (value) {
    case "urban":
      return "Urban - walk-in city density, foot traffic dominant";
    case "suburban_arterial":
      return "Suburban arterial - drive-up roadside, basket-driven trips";
    case "corridor":
      return "Corridor - highway pass-through, single-trip stock-up";
    case "tourism":
      return "Tourism - anchored to a tourism market (Vegas, Aspen, Denver)";
  }
}

export interface LeaderboardTableProps {
  rows: LeaderboardRow[];
  // Pre-computed home rank (from API). When provided, row #1 in the
  // distance-sorted list is annotated with the home store's actual rank.
  homeRank?: number;
  // Iter 37: home summary so the per-competitor expand panel can render
  // your-vs-theirs deltas without re-fetching.
  homeSummary?: HomeSummary;
}

/**
 * LeaderboardTable: distance-ordered list of cohort competitors with the
 * cohort-relative overall score, product count, and top brand chips.
 *
 * Issue #50: shows real per-competitor scores + product counts. The home
 * store does not appear in this list (it gets the header gauge instead).
 */
export function LeaderboardTable({
  rows,
  homeSummary,
}: LeaderboardTableProps): ReactElement {
  const [sortKey, setSortKey] = useState<SortKey>("rank");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [expanded, setExpanded] = useState<string | null>(null);

  const sorted = useMemo(() => {
    // PR 3.5 (closes #210): `_idx` is kept only as a positional fallback
    // for legacy rows that arrive without a server-computed `rank`. The
    // displayed `#N` always prefers `row.rank` (the canonical score-based
    // rank computed by the API as `1 + #competitors with higher
    // overall_score`) so the leaderboard's rank column matches the exec
    // summary regardless of which column the user sorted by.
    const indexed = rows.map((r, i) => ({ ...r, _idx: i + 1 }));
    indexed.sort((a, b) => {
      const av = a[sortKey] ?? (sortKey === "rank" ? a._idx : 0);
      const bv = b[sortKey] ?? (sortKey === "rank" ? b._idx : 0);
      const cmp =
        typeof av === "number" && typeof bv === "number"
          ? av - bv
          : String(av).localeCompare(String(bv));
      return sortDir === "asc" ? cmp : -cmp;
    });
    return indexed;
  }, [rows, sortKey, sortDir]);

  function toggle(key: SortKey): void {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  }

  return (
    <div className="overflow-x-clip isolate">
      <table className="w-full text-sm leading-6 text-text-primary">
        <thead className="sticky top-[6.5rem] z-[var(--z-sticky-table)] bg-bg-base">
          <tr className="text-left text-xs leading-5 text-text-secondary">
            <Th label="Rank" sortKey="rank" current={sortKey} dir={sortDir} onClick={toggle} />
            <Th label="Dispensary" sortKey="name" current={sortKey} dir={sortDir} onClick={toggle} />
            <Th label="Miles" sortKey="miles" current={sortKey} dir={sortDir} onClick={toggle} />
            <Th label="Score" sortKey="overall_score" current={sortKey} dir={sortDir} onClick={toggle} />
            <Th label="Products" sortKey="product_count" current={sortKey} dir={sortDir} onClick={toggle} />
            <th scope="col" className="bg-bg-base pb-2 pr-4">Top brands</th>
            <th scope="col" className="bg-bg-base pb-2 pr-2 print:hidden" aria-label="" />
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, i) => {
            // PR 3.5 (closes #210): the displayed rank is the canonical
            // score-based rank from the API, not the positional index in
            // the current sort. Sorting by distance must NOT renumber
            // rows as #1..#N based on miles - that breaks parity with the
            // exec summary's "Ranked #5 of 10" which uses overall_score.
            // `i + 1` is kept as the last-resort fallback for the (very
            // unlikely) case where the API returns no rank at all.
            const rank = row.rank ?? i + 1;
            const rowId = row.dispensary_id ?? row.id ?? `row-${i}`;
            const borderClass = rank === 1 ? "border-l-2 border-l-mint" : "";
            const score = row.overall_score;
            const products = row.product_count ?? 0;
            const topBrands = (row.top_brands ?? []).slice(0, 3);
            const isExpanded = expanded === rowId;
            const hasDetails =
              !!row.category_breakdown ||
              ((row.top_brands?.length ?? 0) > 3);
            return (
              <Fragment key={rowId}>
              <tr
                className={`border-t border-border align-top ${borderClass} ${
                  hasDetails
                    ? "cursor-pointer hover:bg-bg-elevated/40 focus-within:bg-bg-elevated/40"
                    : ""
                }`}
                data-testid={row.is_home ? "leaderboard-row-home" : undefined}
                data-rank={rank}
                onClick={
                  hasDetails
                    ? () => setExpanded(isExpanded ? null : rowId)
                    : undefined
                }
                onKeyDown={
                  hasDetails
                    ? (event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setExpanded(isExpanded ? null : rowId);
                        }
                      }
                    : undefined
                }
                tabIndex={hasDetails ? 0 : undefined}
                role={hasDetails ? "button" : undefined}
                aria-expanded={hasDetails ? isExpanded : undefined}
                aria-controls={hasDetails ? `detail-${rowId}` : undefined}
              >
                <td className="py-3 pr-4 font-mono text-text-secondary">
                  {rankLabel(rank)}
                </td>
                <td className="py-3 pr-4">
                  <div className="flex items-center">
                    {row.is_home ? (
                      <span
                        aria-label="Your home store"
                        data-testid="home-dot"
                        className="mr-2 inline-block h-2 w-2 rounded-[var(--radius-pill)] bg-mint"
                      />
                    ) : null}
                    <span className="font-medium">{row.name}</span>
                  </div>
                  {row.city ? (
                    <div className="mt-0.5 text-xs leading-5 text-text-secondary">
                      {/* PR 1.3 (#180): cohort can span states. Showing the
                         state code here keeps the cross-state mix legible
                         when the operator scans down the table. NULL-safe -
                         falls back to just the city when state is missing
                         or empty. */}
                      {row.state && row.state.trim().length > 0
                        ? `${row.city}, ${row.state}`
                        : row.city}
                    </div>
                  ) : null}
                  {/*
                    Issue #315: chain-affiliation badge so the operator
                    reads 'who am I actually competing against' instead
                    of a flat list of names. MSO math is structurally
                    different from independent math; flattening them
                    masked that on the original leaderboard.
                  */}
                  {row.chain_affiliation_label ? (
                    <span
                      className={`mt-1 inline-block rounded-[var(--radius-pill)] px-2 py-0.5 text-[10px] leading-4 ${
                        row.chain_affiliation === "independent"
                          ? "border border-border bg-bg-elevated text-text-secondary"
                          : "border border-mint-glow bg-mint-soft text-mint"
                      }`}
                      title={
                        row.chain_size && row.chain_size > 1
                          ? `${row.chain_affiliation_label} - ${row.chain_size} dispensaries under the parent brand`
                          : row.chain_affiliation_label
                      }
                      data-testid={`chain-${rowId}`}
                    >
                      {row.chain_affiliation_label}
                    </span>
                  ) : null}
                  {/*
                    Issue #327: trade-area shape badge. Renders only
                    when the dispensary has been editorially classified
                    (NULL = hide the badge entirely). urban / suburban-
                    arterial / corridor / tourism stores have different
                    cohort-comparison logic; the badge surfaces that
                    next to the chain affiliation so the operator reads
                    the right comparison set.
                  */}
                  {row.trade_area_type ? (
                    <span
                      className="ml-1 mt-1 inline-block rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-2 py-0.5 text-[10px] leading-4 text-text-secondary"
                      title={tradeAreaTitleFor(row.trade_area_type)}
                      data-testid={`trade-area-${rowId}`}
                    >
                      {tradeAreaLabelFor(row.trade_area_type)}
                    </span>
                  ) : null}
                </td>
                <td className="py-3 pr-4 text-text-secondary">
                  {typeof row.miles === "number" ? row.miles.toFixed(1) : "-"}
                </td>
                <td className="py-3 pr-4">
                  {typeof score === "number" ? (
                    <ScoreBadge score={score} />
                  ) : (
                    <span className="text-text-secondary">-</span>
                  )}
                </td>
                <td className="py-3 pr-4 tabular-nums">
                  {products > 0 ? products.toLocaleString() : "-"}
                </td>
                <td className="py-3 pr-4">
                  <div className="flex max-w-[18rem] flex-wrap items-center gap-1">
                    {topBrands.length === 0 ? (
                      <span className="text-text-secondary">-</span>
                    ) : (
                      <>
                        {topBrands.slice(0, 3).map((tb) => (
                          <span
                            key={tb.brand}
                            className="rounded-[var(--radius-pill)] border border-border bg-bg-elevated px-2 py-0.5 text-xs leading-5 text-text-secondary whitespace-nowrap"
                            title={`${tb.count} SKUs`}
                            onClick={(event) => event.stopPropagation()}
                          >
                            {tb.brand}
                          </span>
                        ))}
                        {topBrands.length > 3 ? (
                          <span
                            className="rounded-[var(--radius-pill)] bg-bg-elevated px-2 py-0.5 text-xs leading-5 text-text-secondary tabular-nums"
                            title={topBrands
                              .slice(3)
                              .map((tb) => tb.brand)
                              .join(", ")}
                            onClick={(event) => event.stopPropagation()}
                          >
                            +{topBrands.length - 3}
                          </span>
                        ) : null}
                      </>
                    )}
                  </div>
                </td>
                <td className="py-3 pr-2 text-right text-text-secondary print:hidden">
                  {hasDetails ? (
                    <span
                      aria-hidden="true"
                      className="inline-block tabular-nums text-base"
                      data-testid={`expand-${rowId}`}
                    >
                      {isExpanded ? "▾" : "▸"}
                    </span>
                  ) : null}
                </td>
              </tr>
              {isExpanded ? (
                <tr className="border-t border-border bg-bg-elevated/30">
                  <td colSpan={7} id={`detail-${rowId}`} className="px-4 py-4">
                    <CompetitorDetail row={row} homeSummary={homeSummary} />
                  </td>
                </tr>
              ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Th({
  label,
  sortKey,
  current,
  dir,
  onClick,
}: {
  label: string;
  sortKey: SortKey;
  current: SortKey;
  dir: "asc" | "desc";
  onClick: (k: SortKey) => void;
}): ReactElement {
  // Issue #95: every column is sortable, so show a faint dual-caret on
  // inactive headers and a directional caret on the active one.
  const isActive = current === sortKey;
  const arrow = isActive ? (dir === "asc" ? " ^" : " v") : "";
  return (
    <th scope="col" className="bg-bg-base pb-2 pr-4">
      <button
        type="button"
        onClick={() => onClick(sortKey)}
        className={`inline-flex items-center gap-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow ${
          isActive ? "text-text-primary" : "text-text-secondary"
        }`}
        data-testid={`sort-${sortKey}`}
        aria-sort={isActive ? (dir === "asc" ? "ascending" : "descending") : "none"}
        title={`Sort by ${label.toLowerCase()}`}
      >
        {label}
        <span
          aria-hidden="true"
          className={isActive ? "text-mint" : "text-text-secondary/50"}
        >
          {arrow || " ↕"}
        </span>
      </button>
    </th>
  );
}

// Issue #94: every score gets a color so the eye reads the cohort
// distribution at a glance. Tiers map to absolute thresholds rather
// than cohort quartiles to keep the rendering deterministic and
// printable. 70+ green, 60-69 mint, 45-59 neutral, <45 muted warn.
function ScoreBadge({ score }: { score: number }): ReactElement {
  const rounded = Math.round(score);
  const tone =
    rounded >= 70
      ? "bg-mint text-text-primary"
      : rounded >= 60
      ? "bg-mint-soft text-mint border border-mint-glow"
      : rounded >= 45
      ? "bg-bg-elevated text-text-primary border border-border"
      : "bg-bg-elevated text-text-secondary border border-warning/40";
  return (
    <span
      className={`inline-block rounded-[var(--radius-pill)] px-2 py-0.5 font-medium tabular-nums ${tone}`}
    >
      {formatScore(rounded)}
    </span>
  );
}

const CATEGORY_ORDER = [
  "flower",
  "preroll",
  "vape",
  "concentrate",
  "edible",
  "tincture",
  "topical",
  "accessory",
  "other",
];

function CompetitorDetail({
  row,
  homeSummary,
}: {
  row: LeaderboardRow;
  homeSummary?: HomeSummary;
}): ReactElement {
  const cb = row.category_breakdown ?? {};
  const homeBreakdown = homeSummary?.category_breakdown ?? {};
  const cats = Object.keys(cb).sort((a, b) => {
    const ai = CATEGORY_ORDER.indexOf(a);
    const bi = CATEGORY_ORDER.indexOf(b);
    return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
  });
  const homeBrandSet = new Set(
    (homeSummary?.top_brands ?? []).map((b) => b.brand.toLowerCase()),
  );
  // Iter Wave-3 (#105): filter to brands they carry that the home does not.
  // Buyer's shopping list framing - operator can see which distributor lines
  // to chase. If everything overlaps, fall back to the full top-brands list
  // so the section isn't empty.
  const exclusiveBrands = (row.top_brands ?? []).filter(
    (b) => !homeBrandSet.has(b.brand.toLowerCase()),
  );
  const allBrands =
    exclusiveBrands.length > 0
      ? exclusiveBrands.slice(0, 10)
      : (row.top_brands ?? []).slice(0, 10);
  const showExclusive = exclusiveBrands.length > 0;
  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
      <div>
        <div className="text-xs font-semibold leading-5 text-text-secondary uppercase tracking-wide">
          Category mix
        </div>
        <table className="mt-2 w-full text-xs leading-5">
          <thead>
            <tr className="text-text-secondary">
              <th scope="col" className="pb-1 pr-2 text-left font-normal">
                Category
              </th>
              <th
                scope="col"
                className="pb-1 pr-2 text-right font-normal"
                title="Number of SKUs they carry in this category."
              >
                Their products
              </th>
              <th
                scope="col"
                className="pb-1 pr-2 text-right font-normal"
                title="Number of SKUs you carry in this category."
              >
                Your products
              </th>
              <th
                scope="col"
                className="pb-1 pr-2 text-right font-normal"
                title="Their average price in this category. Extreme outliers ignored."
              >
                Their avg $
              </th>
              <th
                scope="col"
                className="pb-1 pr-2 text-right font-normal"
                title="Your average price in this category. Extreme outliers ignored."
              >
                Your avg $
              </th>
            </tr>
          </thead>
          <tbody>
            {cats.map((c) => {
              const theirs = cb[c] as CategoryStats | undefined;
              const yours = homeBreakdown[c] as CategoryStats | undefined;
              const theirsCount = theirs?.count ?? 0;
              const yoursCount = yours?.count ?? 0;
              const yoursTone =
                yoursCount === 0
                  ? "text-text-secondary"
                  : yoursCount >= theirsCount
                  ? "text-mint"
                  : "text-text-primary";
              const theirsPrice = theirs?.avg_price_cents
                ? formatAggregateFromCents(theirs.avg_price_cents)
                : "-";
              const yoursPrice = yours?.avg_price_cents
                ? formatAggregateFromCents(yours.avg_price_cents)
                : "-";
              return (
                <tr key={c} className="border-t border-border">
                  <td className="py-1 pr-2 text-text-primary capitalize">{c}</td>
                  <td className="py-1 pr-2 text-right tabular-nums">
                    {theirsCount.toLocaleString()}
                  </td>
                  <td className={`py-1 pr-2 text-right tabular-nums ${yoursTone}`}>
                    {yoursCount > 0 ? yoursCount.toLocaleString() : "-"}
                  </td>
                  <td className="py-1 pr-2 text-right text-text-secondary tabular-nums">
                    {theirsPrice}
                  </td>
                  <td className="py-1 pr-2 text-right text-text-primary tabular-nums">
                    {yoursPrice}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <div className="text-xs font-semibold leading-5 text-text-secondary uppercase tracking-wide">
          {showExclusive
            ? "Top brands they carry that you don't"
            : "Top brands they carry"}
          {showExclusive ? (
            <span className="ml-2 rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-[10px] text-mint normal-case">
              {exclusiveBrands.length} brand
              {exclusiveBrands.length === 1 ? "" : "s"} you could pick up
            </span>
          ) : null}
        </div>
        <ul className="mt-2 flex flex-wrap gap-1">
          {allBrands.length === 0 ? (
            <li className="text-xs text-text-secondary">-</li>
          ) : (
            allBrands.map((tb) => {
              const isGap = !homeBrandSet.has(tb.brand.toLowerCase());
              return (
                <li
                  key={tb.brand}
                  className={`flex items-center gap-1 rounded-[var(--radius-pill)] border px-2 py-0.5 text-xs leading-5 ${
                    isGap
                      ? "border-mint/40 bg-mint-soft text-mint"
                      : "border-border bg-bg-elevated text-text-secondary"
                  }`}
                  title={`${tb.count} SKUs`}
                >
                  <span>{tb.brand}</span>
                  <span className="tabular-nums opacity-70">{tb.count}</span>
                </li>
              );
            })
          )}
        </ul>
      </div>
    </div>
  );
}
