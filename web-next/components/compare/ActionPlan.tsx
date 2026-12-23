import type { ReactElement } from "react";
import {
  splitImprovementsByBucket,
  type ImprovementEntry,
  type LeaderboardRow,
} from "@/lib/compare/report";
import { computeProjection } from "@/lib/compare/projection";

export interface ActionPlanProps {
  improvements: ImprovementEntry[];
  // Iter 41: when present, render a score projection card alongside
  // the bucket grid showing "today X -> after plan Y".
  homeScore?: number;
  // Iter 63: when present, project the post-plan rank against the
  // cohort and surface the rank ladder ("#5 -> #2").
  leaderboard?: LeaderboardRow[];
  currentRank?: number;
}

/**
 * ActionPlan: bucket the improvements into Now / Next / Later lanes.
 *
 * Issue #311: bucketing is now capacity-aware on the backend
 * (api/services/scoring/improvements.py _assign_now_next_later). The
 * server enforces 1 card per owner in NOW, 3 cards total in NOW, and
 * a 30-focused-hour budget so the action plan stays capacity-feasible
 * at week 1. The FE reads those buckets via splitImprovementsByBucket
 * and falls back to the ROI tercile heuristic only on legacy payloads
 * where no card carries an explicit bucket field.
 *
 * Issue #129: the legacy fallback ranks by impact / effort_label so
 * cheap high-impact wins compound first when bucketing is missing
 * from the payload entirely.
 */
const EFFORT_COST: Record<string, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

function effortCost(imp: ImprovementEntry): number {
  const label = (imp.effort_label ?? "medium").toLowerCase();
  return EFFORT_COST[label] ?? EFFORT_COST.medium;
}

function roi(imp: ImprovementEntry): number {
  const impact = imp.estimated_impact ?? imp.uplift_points ?? 0;
  return impact / effortCost(imp);
}

function bucketsFromImprovements(
  improvements: ImprovementEntry[],
): {
  now: ImprovementEntry[];
  next: ImprovementEntry[];
  later: ImprovementEntry[];
} {
  // Issue #311: prefer the capacity-aware backend buckets when at
  // least one card declares one. We can't mix the two systems (a
  // partial-bucket payload would render some cards twice if we also
  // applied the legacy tercile cut), so trust the backend whenever
  // any bucket is set.
  const anyBucketed = improvements.some(
    (imp) => imp.bucket === "now" || imp.bucket === "next" || imp.bucket === "later",
  );
  if (anyBucketed) {
    return splitImprovementsByBucket(improvements);
  }
  // Legacy fallback: tercile cut by ROI. Preserves pre-#311 behaviour
  // when an older persisted report renders.
  const ranked = [...improvements].sort((a, b) => roi(b) - roi(a));
  const total = ranked.length;
  const cutNow = Math.ceil(total / 3);
  const cutNext = Math.ceil((2 * total) / 3);
  return {
    now: ranked.slice(0, cutNow),
    next: ranked.slice(cutNow, cutNext),
    later: ranked.slice(cutNext),
  };
}

export function ActionPlan({
  improvements,
  homeScore,
  leaderboard,
  currentRank,
}: ActionPlanProps): ReactElement | null {
  if (improvements.length === 0) return null;
  const buckets = bucketsFromImprovements(improvements);
  // PR 1.2 (#220, #233): pull projected score + total lift from the
  // shared helper so the action plan tile, executive summary, and
  // cover all read the same numbers. Previously each call site
  // computed `Math.round(homeScore + totalImpact)` independently,
  // which drifted on IEEE 754 sums (e.g. impacts that displayed as
  // "+13.8" but summed to 13.78 produced 52 here and 53 in
  // the executive summary for the same payload).
  const projection = computeProjection(homeScore ?? 0, improvements);
  const totalImpact = projection.totalLift;

  // Iter 63 + #321: project the post-plan rank against the cohort
  // under three scenarios so operators don't read a single integer
  // as a commitment. cohortFlat is the best case (the cohort holds
  // still); cohortTypical is the median case where the cohort invests
  // at ~half home's pace; cohortAccelerates is the worst case where
  // the cohort closes gaps as fast as home does.
  const rankRange = projectRankRange(
    homeScore ?? null,
    totalImpact,
    leaderboard,
  );

  return (
    <section
      className="flex flex-col gap-4"
      data-testid="action-plan"
      aria-label="Action plan"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Action plan
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          Recommendations sequenced by impact-per-effort. Start with Now, work
          down as bandwidth allows.
        </p>
      </header>
      {typeof homeScore === "number" && totalImpact > 0 ? (
        <div
          className="flex flex-wrap items-center gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4"
          data-testid="score-projection"
        >
          <div className="flex flex-col">
            <span className="text-xs leading-5 text-text-secondary uppercase tracking-wide">
              Today
            </span>
            <span className="text-2xl leading-7 font-semibold tabular-nums text-text-primary">
              {projection.currentScoreRounded}
            </span>
          </div>
          <span className="text-text-secondary" aria-hidden>
            -&gt;
          </span>
          <div className="flex flex-col">
            <span className="text-xs leading-5 text-text-secondary uppercase tracking-wide">
              After plan
            </span>
            <span className="text-2xl leading-7 font-semibold tabular-nums text-mint">
              {projection.projectedScoreRounded}
            </span>
          </div>
          <p
            className="ml-auto max-w-md text-xs leading-5 text-text-secondary"
            title="Estimates assume ~70% gap closure on each dimension and count every dimension the same. Real-world recovery varies by category and operator effort. Numbers are guidance, not guarantees."
          >
            Closing every gap below adds an estimated{" "}
            <strong className="text-text-primary tabular-nums">
              +{projection.totalLift.toFixed(1)}
            </strong>{" "}
            points to the overall menu score (assumes ~70% gap closure).
          </p>
        </div>
      ) : null}
      {rankRange !== null && currentRank ? (
        <div
          className="flex flex-col gap-2 rounded-[var(--radius-card)] border border-mint-glow bg-mint-soft px-4 py-3 text-sm leading-6 text-text-primary"
          data-testid="rank-projection"
        >
          <span className="text-xs uppercase tracking-wide text-text-secondary">
            Projected rank from #{currentRank} after plan
          </span>
          {/*
            Issue #321: render the rank as a range across three cohort-
            investment scenarios. Single-integer projection ('#10 -> #4')
            was reading as a commitment; the wave-2 manager review
            flagged that operators were holding leadership to numbers
            the math couldn't underwrite.
          */}
          <ul
            className="flex flex-col gap-1 text-sm leading-6 tabular-nums"
            data-testid="rank-projection-scenarios"
          >
            <li>
              <span className="text-text-secondary">Cohort holds flat: </span>
              <strong className="text-mint">
                {formatRankRange(rankRange.cohortFlat, rankRange.cohortFlat)}
              </strong>
              <span className="text-xs text-text-secondary"> (best case)</span>
            </li>
            <li>
              <span className="text-text-secondary">Cohort invests at typical pace: </span>
              <strong className="text-text-primary">
                {formatRankRange(
                  rankRange.cohortTypicalLow,
                  rankRange.cohortTypicalHigh,
                )}
              </strong>
              <span className="text-xs text-text-secondary"> (median case)</span>
            </li>
            <li>
              <span className="text-text-secondary">Cohort accelerates: </span>
              <strong className="text-text-primary">
                {formatRankRange(
                  rankRange.cohortAccelerates,
                  rankRange.cohortAccelerates,
                )}
              </strong>
              <span className="text-xs text-text-secondary"> (worst case)</span>
            </li>
          </ul>
          <span className="text-xs text-text-secondary">
            Scenarios assume the cohort lifts at 0%, ~50%, and 100% of your
            projected gain. Real rank converges if competitors invest in
            their menus in parallel - plan against the median case.
          </span>
        </div>
      ) : null}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Bucket
          label="Now"
          tone="urgent"
          items={buckets.now}
          emptyText="No urgent fixes flagged."
        />
        <Bucket
          label="Next"
          tone="standard"
          items={buckets.next}
          emptyText="Nothing in this lane right now."
        />
        <Bucket
          label="Later"
          tone="maintain"
          items={buckets.later}
          emptyText="No items queued."
        />
      </div>
    </section>
  );
}

function Bucket({
  label,
  tone,
  items,
  emptyText,
}: {
  label: string;
  tone: "urgent" | "standard" | "maintain";
  items: ImprovementEntry[];
  emptyText: string;
}): ReactElement {
  const headerTone =
    tone === "urgent"
      ? "text-mint"
      : tone === "standard"
      ? "text-text-primary"
      : "text-text-secondary";
  return (
    // PR 3.8 (refs #152): keep each Now / Next / Later bucket together
    // on a single PDF page when it fits. Without this, a single
    // straggler card from the previous bucket was getting orphaned
    // onto a near-empty final page (one short card
    // alone on the last page). If a bucket is too tall to fit on the
    // remaining space the renderer still falls back to splitting it,
    // but the common case of small buckets stays whole.
    <div className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-4 break-inside-avoid">
      <div className="flex items-center justify-between">
        <span className={`text-xs font-semibold uppercase tracking-wide ${headerTone}`}>
          {label}
        </span>
        <span className="text-xs leading-5 text-text-secondary tabular-nums">
          {items.length} item{items.length === 1 ? "" : "s"}
        </span>
      </div>
      {items.length === 0 ? (
        <p className="text-xs leading-5 text-text-secondary">{emptyText}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {items.map((imp, i) => (
            // PR 3.7 (refs #152) item #6: keep each Now/Next/Later card
            // body on a single PDF page. Without `break-inside-avoid`
            // Chromium happily orphan-paragraphed the body line onto
            // the next page, leaving the title + impact pill stranded
            // on the prior page.
            <li
              key={imp.id ?? `${imp.dimension ?? "x"}-${i}`}
              className="flex flex-col gap-1 border-t border-border pt-3 first:border-t-0 first:pt-0 break-inside-avoid"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-medium leading-6 text-text-primary">
                  {imp.title ?? imp.headline ?? "Improvement"}
                </span>
                {typeof imp.estimated_impact === "number" && imp.estimated_impact > 0 ? (
                  <span className="shrink-0 rounded-[var(--radius-pill)] bg-mint-soft px-2 py-0.5 text-xs leading-5 text-mint tabular-nums">
                    +{imp.estimated_impact.toFixed(1)} pts
                  </span>
                ) : null}
              </div>
              {imp.action ? (
                <p className="text-xs leading-5 text-text-secondary">
                  {imp.action}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * Issue #321: rank-projection scenario shape. Holding `null` for any
 * field means "couldn't compute" - the FE renders a fallback rather
 * than guessing at false precision.
 */
export interface RankProjection {
  /** Best case: cohort holds flat, home gets the full lift. */
  cohortFlat: number | null;
  /**
   * Median case range: cohort invests at typical pace (~half home's
   * lift as a proxy). Rendered as 'X-Y' when low != high; if cohort
   * variance is too small to widen the band, low === high.
   */
  cohortTypicalLow: number | null;
  cohortTypicalHigh: number | null;
  /** Worst case: cohort accelerates and lifts by the same amount home does. */
  cohortAccelerates: number | null;
}


function rankAgainstCohort(
  homeProjected: number,
  cohortLift: number,
  leaderboard: LeaderboardRow[],
): number {
  // Bump every competitor by cohortLift before counting strict-aheads.
  // We don't drop scores past 100 - the rubric ceiling handles that on
  // home; cohort competitors with capped scores stay where they are
  // because lift-against-a-ceiling is itself a flat-cohort outcome.
  const ahead = leaderboard.filter((r) => {
    if (typeof r.overall_score !== "number") return false;
    const adjusted = Math.min(100, r.overall_score + cohortLift);
    return adjusted > homeProjected;
  }).length;
  return ahead + 1;
}


function projectRankRange(
  homeScore: number | null,
  totalImpact: number,
  leaderboard: LeaderboardRow[] | undefined,
): RankProjection | null {
  if (
    homeScore === null ||
    totalImpact <= 0 ||
    !leaderboard ||
    leaderboard.length === 0
  ) {
    return null;
  }
  // Home's projected score against the cohort lift-band. Cohort lift
  // estimates use totalImpact as the anchor: 0 = flat, 50% = typical
  // (assumes cohort moves at half home's pace because the report
  // doesn't see their action plans), 100% = accelerates (cohort
  // closes gaps at the same rate). The range is intentionally wide so
  // operators don't read the integer as a commitment.
  const projected = Math.min(100, homeScore + totalImpact);
  // Typical band derived from cohort scoring variance: at low variance
  // the band collapses to a single rank (rare); at high variance
  // typical-low and typical-high span 1-3 ranks. We compute as
  // pace-low = 35% lift, pace-high = 65% lift to keep the math
  // independent of the leaderboard length.
  return {
    cohortFlat: rankAgainstCohort(projected, 0, leaderboard),
    cohortTypicalLow: rankAgainstCohort(projected, totalImpact * 0.35, leaderboard),
    cohortTypicalHigh: rankAgainstCohort(projected, totalImpact * 0.65, leaderboard),
    cohortAccelerates: rankAgainstCohort(projected, totalImpact, leaderboard),
  };
}


/**
 * Issue #321: legacy single-integer rank projection. Kept for callers
 * that want the optimistic 'cohort holds flat' number; the action
 * plan callout now renders the range from projectRankRange instead.
 */
function projectRank(
  homeScore: number | null,
  totalImpact: number,
  leaderboard: LeaderboardRow[] | undefined,
): number | null {
  const range = projectRankRange(homeScore, totalImpact, leaderboard);
  return range?.cohortFlat ?? null;
}


function formatRankRange(low: number | null, high: number | null): string {
  if (low === null || high === null) return "?";
  if (low === high) return `#${low}`;
  // Always present low-to-high so the range reads naturally regardless
  // of how the underlying math ordered them.
  const lo = Math.min(low, high);
  const hi = Math.max(low, high);
  return `#${lo}-${hi}`;
}
