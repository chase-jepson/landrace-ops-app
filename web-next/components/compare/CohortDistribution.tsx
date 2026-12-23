"use client";

import type { ReactElement } from "react";
import type { LeaderboardRow } from "@/lib/compare/report";

export interface CohortDistributionProps {
  homeScore: number;
  homeName: string;
  leaderboard: LeaderboardRow[];
}

const SVG_WIDTH = 100;
const SVG_HEIGHT = 30;
const AXIS_Y = 14;
const BOX_HALF_HEIGHT = 4;
const WHISKER_TICK_HALF = 3;

/**
 * Cohort score distribution as a horizontal box-plot SVG.
 *
 * Issue #109: the prior dots-on-a-line treatment was confusing - dots
 * overlapped, the You label drifted off the actual marker, and the
 * three axis labels (min/mid/max) were sparse. A box-plot shows the
 * cohort's min, Q1, median, Q3, max and pins the operator's score with
 * an unambiguous labeled marker below the axis. Labels never overlap
 * the IQR box because the You marker sits on a separate axis baseline.
 *
 * SVG-based for print determinism (#61 carryover).
 */
export function CohortDistribution({
  homeScore,
  homeName,
  leaderboard,
}: CohortDistributionProps): ReactElement | null {
  const scored = leaderboard.filter(
    (r): r is LeaderboardRow & { overall_score: number } =>
      typeof r.overall_score === "number" && r.overall_score > 0,
  );
  if (scored.length === 0) return null;

  const cohortScores = scored.map((r) => r.overall_score).sort((a, b) => a - b);
  const minScore = cohortScores[0];
  const maxScore = cohortScores[cohortScores.length - 1];
  const median = quantile(cohortScores, 0.5);
  const q1 = quantile(cohortScores, 0.25);
  const q3 = quantile(cohortScores, 0.75);

  // Render axis range with breathing room around the cohort + home score.
  const axisMin = Math.max(0, Math.floor(Math.min(minScore, homeScore) - 5));
  const axisMax = Math.min(100, Math.ceil(Math.max(maxScore, homeScore) + 5));
  const axisRange = Math.max(1, axisMax - axisMin);

  function pct(score: number): number {
    return ((score - axisMin) / axisRange) * SVG_WIDTH;
  }

  const homeX = pct(homeScore);
  const isHomeOutsideIQR = homeScore < q1 || homeScore > q3;
  const labelHalfWidth = 9;
  const labelX = Math.min(
    SVG_WIDTH - labelHalfWidth,
    Math.max(labelHalfWidth, homeX),
  );

  return (
    <section
      className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
      data-testid="cohort-distribution"
    >
      <header className="flex items-baseline justify-between">
        <h3 className="text-base leading-6 font-semibold text-text-primary">
          Where you sit in the market
        </h3>
        <span className="text-xs leading-5 text-text-secondary">
          {scored.length} competitors scored
        </span>
      </header>
      {/* PR 3.6 (refs #152): cap the box-plot's rendered width so the
         whiskers don't stretch arbitrarily wide on desktop. The SVG
         keeps its 100/30 viewBox + non-uniform scaling so labels sit
         where they already do; only the outer container is constrained.
         max-w-2xl + mx-auto keeps it responsive on mobile. */}
      <svg
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        preserveAspectRatio="none"
        className="mx-auto h-20 w-full max-w-2xl"
        role="img"
        aria-label={`Score distribution: you at ${Math.round(homeScore)} among ${scored.length} competitors. Cohort min ${Math.round(minScore)}, Q1 ${Math.round(q1)}, median ${Math.round(median)}, Q3 ${Math.round(q3)}, max ${Math.round(maxScore)}.`}
      >
        {/* Whisker line: cohort min to max */}
        <line
          x1={pct(minScore)}
          x2={pct(maxScore)}
          y1={AXIS_Y}
          y2={AXIS_Y}
          stroke="var(--color-text-secondary)"
          strokeWidth={0.4}
        />
        {/* Whisker end caps */}
        <line
          x1={pct(minScore)}
          x2={pct(minScore)}
          y1={AXIS_Y - WHISKER_TICK_HALF}
          y2={AXIS_Y + WHISKER_TICK_HALF}
          stroke="var(--color-text-secondary)"
          strokeWidth={0.4}
        />
        <line
          x1={pct(maxScore)}
          x2={pct(maxScore)}
          y1={AXIS_Y - WHISKER_TICK_HALF}
          y2={AXIS_Y + WHISKER_TICK_HALF}
          stroke="var(--color-text-secondary)"
          strokeWidth={0.4}
        />
        {/* IQR box */}
        <rect
          x={pct(q1)}
          y={AXIS_Y - BOX_HALF_HEIGHT}
          width={Math.max(0.5, pct(q3) - pct(q1))}
          height={BOX_HALF_HEIGHT * 2}
          fill="var(--color-bg-base)"
          stroke="var(--color-text-secondary)"
          strokeWidth={0.4}
        />
        {/* Median tick */}
        <line
          x1={pct(median)}
          x2={pct(median)}
          y1={AXIS_Y - BOX_HALF_HEIGHT}
          y2={AXIS_Y + BOX_HALF_HEIGHT}
          stroke="var(--color-text-primary)"
          strokeWidth={0.7}
        />
        {/* Tick labels above the box */}
        <text
          x={pct(minScore)}
          y={AXIS_Y - BOX_HALF_HEIGHT - 1.5}
          textAnchor="middle"
          fontSize={2.6}
          fill="var(--color-text-secondary)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {Math.round(minScore)}
        </text>
        <text
          x={pct(median)}
          y={AXIS_Y - BOX_HALF_HEIGHT - 1.5}
          textAnchor="middle"
          fontSize={2.6}
          fill="var(--color-text-secondary)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          median {Math.round(median)}
        </text>
        <text
          x={pct(maxScore)}
          y={AXIS_Y - BOX_HALF_HEIGHT - 1.5}
          textAnchor="middle"
          fontSize={2.6}
          fill="var(--color-text-secondary)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {Math.round(maxScore)}
        </text>
        {/* Home marker - separate axis baseline below the box */}
        <g data-testid="cohort-home-marker">
          <line
            x1={homeX}
            x2={homeX}
            y1={AXIS_Y + BOX_HALF_HEIGHT}
            y2={AXIS_Y + BOX_HALF_HEIGHT + 3}
            stroke={isHomeOutsideIQR ? "var(--color-warning)" : "var(--color-mint)"}
            strokeWidth={0.5}
          />
          <circle
            cx={homeX}
            cy={AXIS_Y + BOX_HALF_HEIGHT + 4}
            r={1.6}
            fill={isHomeOutsideIQR ? "var(--color-warning)" : "var(--color-mint)"}
            stroke="var(--color-bg-elevated)"
            strokeWidth={0.4}
          >
            <title>
              {homeName}: {Math.round(homeScore)}
            </title>
          </circle>
          <text
            x={labelX}
            y={AXIS_Y + BOX_HALF_HEIGHT + 9}
            textAnchor="middle"
            fontSize={3}
            fontWeight={600}
            fill={isHomeOutsideIQR ? "var(--color-warning)" : "var(--color-mint)"}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            You: {Math.round(homeScore)}
          </text>
        </g>
      </svg>
      <p className="text-[10px] leading-4 text-text-secondary">
        Box shows the middle 50% of cohort scores ({Math.round(q1)}-{Math.round(q3)}). Median {Math.round(median)}. Whiskers extend to the cohort min and max.
      </p>
    </section>
  );
}

/**
 * Compute a quantile from a sorted ascending array using linear
 * interpolation between the two nearest ranks. Empty array returns 0;
 * single-element array returns that value.
 */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (base + 1 < sorted.length) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}
