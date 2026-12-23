"use client";

import type { ReactElement } from "react";
import { formatScore } from "@/lib/compare/report";

export interface ScoreGaugeProps {
  score: number;
  cohortMedian?: number;
  topPerformerScore?: number;
  size?: "display" | "card";
}

/**
 * ScoreGauge: 0-100 score with a linear gauge, cohort-median tick, and
 * cohort-best tick.
 *
 * Issues #66 (hero-bar over-fill misleads), #78 (pipe-character ticks
 * looked like rendering artifacts).
 *
 * Below the cohort median, the bar is muted neutral. Above the median,
 * it fills with mint up to the score. This keeps a 59 from reading as
 * an A-grade fill in a market where everyone scores 50-70.
 *
 * The median and best markers are rendered as proper SVG ticks with
 * labels below the bar, replacing the prior pipe-character glyphs.
 */
export function ScoreGauge({
  score,
  cohortMedian,
  topPerformerScore,
  size = "card",
}: ScoreGaugeProps): ReactElement {
  const clamped = Math.min(100, Math.max(0, score));
  const medianPct =
    cohortMedian !== undefined && cohortMedian > 0
      ? Math.min(100, Math.max(0, cohortMedian))
      : null;
  const topPct =
    topPerformerScore !== undefined && topPerformerScore > 0
      ? Math.min(100, Math.max(0, topPerformerScore))
      : null;
  const numberClass =
    size === "display"
      ? "text-4xl leading-tight font-semibold tracking-tight text-text-primary"
      : "text-xl leading-7 font-semibold text-text-primary";
  const delta =
    cohortMedian && cohortMedian > 0 ? clamped - cohortMedian : null;

  // Iter 32-66: split fill into a neutral lower segment up to the
  // median, then mint above. Below-median scores get only the neutral
  // segment up to the score.
  const aboveMedian = medianPct !== null && clamped > medianPct;
  const neutralWidth = medianPct !== null
    ? Math.min(clamped, medianPct)
    : clamped;
  const mintStart = medianPct ?? 0;
  const mintWidth = aboveMedian ? clamped - mintStart : 0;

  return (
    <div
      className="flex flex-col gap-2"
      role="img"
      aria-label={`Score ${formatScore(score)} out of 100`}
    >
      <div className="flex items-baseline gap-3">
        <span className={numberClass}>{formatScore(score)}</span>
        {delta !== null ? (
          <span
            className={`text-sm leading-6 font-medium ${
              delta >= 0 ? "text-mint" : "text-text-secondary"
            }`}
          >
            {delta >= 0 ? "+" : ""}
            {delta.toFixed(1)} vs cohort
          </span>
        ) : null}
      </div>
      <div
        className="relative h-2 w-full rounded-[var(--radius-pill)] bg-surface-1"
        aria-hidden="true"
        data-testid="score-gauge-track"
      >
        <div
          className="absolute inset-y-0 left-0 rounded-l-[var(--radius-pill)] bg-text-secondary/40"
          style={{ width: `${neutralWidth}%` }}
          data-testid="score-gauge-fill-neutral"
        />
        {mintWidth > 0 ? (
          <div
            className="absolute inset-y-0 bg-mint"
            style={{ left: `${mintStart}%`, width: `${mintWidth}%` }}
            data-testid="score-gauge-fill"
          />
        ) : null}
        {medianPct !== null ? (
          <div
            className="absolute -top-1 h-4 w-px bg-text-secondary"
            style={{ left: `${medianPct}%` }}
            title={`Cohort median: ${formatScore(cohortMedian!)}`}
            data-testid="score-gauge-median"
          />
        ) : null}
        {topPct !== null ? (
          <div
            className="absolute -top-1 h-4 w-0.5 bg-mint"
            style={{ left: `${topPct}%` }}
            title={`Top performer: ${formatScore(topPerformerScore!)}`}
            data-testid="score-gauge-top"
          />
        ) : null}
      </div>
      {medianPct !== null || topPct !== null ? (
        renderTickLabels({
          medianPct,
          topPct,
          cohortMedian,
          topPerformerScore,
          homeScore: clamped,
        })
      ) : null}
    </div>
  );
}

interface TickLabelArgs {
  medianPct: number | null;
  topPct: number | null;
  cohortMedian: number | undefined;
  topPerformerScore: number | undefined;
  /** PR 3.7 (refs #152) item #9: home score (clamped 0-100) so the
   *  combined "median = best" label can drop the mint tone when the
   *  home is at parity or below the cohort median. */
  homeScore: number;
}

/**
 * Edge-clamp threshold (percent of the track width). When a tick sits
 * within this distance of either edge, the label anchors to that edge
 * rather than centering via translate(-50%) so it does not clip past
 * the gauge boundary. PR 3.6 (#152): "median = best 100" was being
 * centered at left:100% which painted half the label off the right
 * edge.
 */
const EDGE_CLAMP_PCT = 10;

/**
 * Compute the inline style that anchors a tick label without letting
 * it clip past the edge. PR 3.6: at >=90% we anchor to right:0 (no
 * translate); at <=10% we anchor to left:0 (no translate); otherwise
 * we keep the historical centered-via-translate behavior.
 */
function tickLabelStyle(pct: number): React.CSSProperties {
  if (pct >= 100 - EDGE_CLAMP_PCT) {
    return { right: "0%" };
  }
  if (pct <= EDGE_CLAMP_PCT) {
    return { left: "0%" };
  }
  return { left: `${pct}%`, transform: "translateX(-50%)" };
}

/**
 * Renders the tick labels below the gauge bar. Issue #127: median and
 * best labels were overlapping into illegible mash when their values
 * were close (e.g. median 69 / best 69). When the two ticks sit within
 * a small percent of each other, we either merge them into a single
 * combined label (when values match) or stack them vertically (when
 * values differ but visually overlap).
 *
 * PR 3.6 (#152): edge-clamp the labels via tickLabelStyle so a 100/100
 * "median = best 100" no longer paints half off the right edge of the
 * gauge.
 */
function renderTickLabels({
  medianPct,
  topPct,
  cohortMedian,
  topPerformerScore,
  homeScore,
}: TickLabelArgs): ReactElement {
  const both = medianPct !== null && topPct !== null;
  const valuesMatch =
    both &&
    cohortMedian !== undefined &&
    topPerformerScore !== undefined &&
    Math.round(cohortMedian) === Math.round(topPerformerScore);
  const tooClose =
    both && Math.abs((medianPct as number) - (topPct as number)) < 8;

  // Both ticks land on (effectively) the same value, combine into one label.
  // PR 3.7 (refs #152) item #9: render mint only when the home score is
  // strictly above the cohort median. At parity (delta 0) or below, the
  // green tone reads as "you're winning" but the home isn't, so the
  // combined label falls back to the secondary text color.
  if (valuesMatch && cohortMedian !== undefined) {
    const homeBeatsCohort = homeScore > cohortMedian;
    const toneClass = homeBeatsCohort ? "text-mint" : "text-text-secondary";
    return (
      <div className="relative h-4">
        <span
          className={`absolute text-[10px] leading-4 ${toneClass} tabular-nums`}
          style={tickLabelStyle(medianPct as number)}
          data-testid="score-gauge-label-combined"
        >
          median = best {formatScore(cohortMedian)}
        </span>
      </div>
    );
  }

  // Ticks are close but values differ, stack labels on two rows so they
  // don't run into each other.
  if (tooClose) {
    return (
      <div className="relative h-8">
        {medianPct !== null && cohortMedian !== undefined ? (
          <span
            className="absolute top-0 text-[10px] leading-4 text-text-secondary tabular-nums"
            style={tickLabelStyle(medianPct)}
            data-testid="score-gauge-label-median"
          >
            median {formatScore(cohortMedian)}
          </span>
        ) : null}
        {topPct !== null && topPerformerScore !== undefined ? (
          <span
            className="absolute top-4 text-[10px] leading-4 text-mint tabular-nums"
            style={tickLabelStyle(topPct)}
            data-testid="score-gauge-label-best"
          >
            best {formatScore(topPerformerScore)}
          </span>
        ) : null}
      </div>
    );
  }

  // Default: side-by-side single row, no overlap risk.
  return (
    <div className="relative h-4">
      {medianPct !== null && cohortMedian !== undefined ? (
        <span
          className="absolute text-[10px] leading-4 text-text-secondary tabular-nums"
          style={tickLabelStyle(medianPct)}
          data-testid="score-gauge-label-median"
        >
          median {formatScore(cohortMedian)}
        </span>
      ) : null}
      {topPct !== null && topPerformerScore !== undefined ? (
        <span
          className="absolute text-[10px] leading-4 text-mint tabular-nums"
          style={tickLabelStyle(topPct)}
          data-testid="score-gauge-label-best"
        >
          best {formatScore(topPerformerScore)}
        </span>
      ) : null}
    </div>
  );
}
