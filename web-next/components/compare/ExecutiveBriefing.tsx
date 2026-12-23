"use client";

import type { ReactElement, ReactNode } from "react";
import {
  DIMENSION_LABELS,
  isFreshnessUnknown,
  type DimensionKey,
  type DimensionResult,
  type ImprovementEntry,
} from "@/lib/compare/report";

export interface ExecutiveBriefingProps {
  homeName: string;
  homeScore: number;
  cohortMedian: number | undefined;
  rank: number | undefined;
  cohortSize: number | undefined;
  dimensions: DimensionResult[];
  improvements: ImprovementEntry[];
}

/**
 * Iter 62 - the one-paragraph briefing every consulting deck has on
 * slide 2. Synthesizes rank, the single biggest weakness, and the
 * top fix into a tight read meant for an operator's CFO or owner.
 *
 * Iter Wave-4 (#108): replaced numbered prose with 3 stat cards
 * (POSITION / BIGGEST GAP / TOP RECOMMENDATION). Each card surfaces a
 * scannable big number/headline with one supporting line, instead of
 * the dense single-paragraph rows that were hard to read.
 */
export function ExecutiveBriefing({
  homeScore,
  cohortMedian,
  rank,
  cohortSize,
  dimensions,
  improvements,
}: ExecutiveBriefingProps): ReactElement | null {
  const position = buildPosition(homeScore, cohortMedian, rank, cohortSize);
  const weakest = pickWeakestDim(dimensions, cohortMedian ?? 50);
  const topImprovement = improvements[0] ?? null;

  if (!position && !weakest && !topImprovement) return null;

  return (
    <section
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-mint-glow bg-mint-soft p-6"
      data-testid="executive-briefing"
      aria-label="Executive briefing"
    >
      <header className="flex items-baseline justify-between gap-2">
        <h2 className="text-base leading-6 font-semibold text-text-primary">
          Executive briefing
        </h2>
        <span className="text-[10px] leading-4 uppercase tracking-wide text-text-secondary">
          Summary
        </span>
      </header>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {position ? (
          <BriefingCard label="Position">
            <BigStat>{position.headline}</BigStat>
            {position.sub ? <SubStat>{position.sub}</SubStat> : null}
            {position.footnote ? (
              <FootStat tone={position.footTone}>{position.footnote}</FootStat>
            ) : null}
          </BriefingCard>
        ) : null}
        {weakest ? (
          <BriefingCard label="Biggest gap">
            <BigStat>{weakest.label}</BigStat>
            <SubStat>Score {Math.round(weakest.score)}</SubStat>
            <FootStat tone="warn">
              {Math.round(weakest.gap)} pts below cohort median
            </FootStat>
          </BriefingCard>
        ) : null}
        {topImprovement ? (
          <BriefingCard label="Top recommendation">
            <BigStat>
              {topImprovement.title ?? topImprovement.headline ?? "See Improvements tab"}
            </BigStat>
            {typeof topImprovement.estimated_impact === "number" &&
            topImprovement.estimated_impact > 0 ? (
              <FootStat tone="positive">
                +{topImprovement.estimated_impact.toFixed(1)} pts projected
              </FootStat>
            ) : null}
          </BriefingCard>
        ) : null}
      </div>
    </section>
  );
}

interface BriefingCardProps {
  label: string;
  children: ReactNode;
}

function BriefingCard({ label, children }: BriefingCardProps): ReactElement {
  return (
    <div className="flex flex-col gap-1.5 rounded-[var(--radius-card)] border border-mint-glow/50 bg-bg-base/70 p-4">
      <span className="text-[10px] font-semibold leading-4 uppercase tracking-wide text-text-secondary">
        {label}
      </span>
      {children}
    </div>
  );
}

function BigStat({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="text-lg leading-6 font-semibold text-text-primary">
      {children}
    </span>
  );
}

function SubStat({ children }: { children: ReactNode }): ReactElement {
  return (
    <span className="text-sm leading-5 text-text-primary tabular-nums">
      {children}
    </span>
  );
}

function FootStat({
  tone = "neutral",
  children,
}: {
  tone?: "positive" | "warn" | "neutral";
  children: ReactNode;
}): ReactElement {
  const cls =
    tone === "positive"
      ? "text-mint"
      : tone === "warn"
        ? "text-amber-l"
        : "text-text-secondary";
  return (
    <span className={`text-xs leading-5 tabular-nums ${cls}`}>{children}</span>
  );
}

interface PositionStat {
  headline: string;
  sub?: string | null;
  footnote?: string | null;
  footTone?: "positive" | "warn" | "neutral";
}

function buildPosition(
  score: number,
  median: number | undefined,
  rank: number | undefined,
  totalInCohort: number | null | undefined,
): PositionStat | null {
  // PR 5.9 (#281): when home scores below every cohort competitor,
  // rank can exceed totalInCohort (cohort_size counts competitors
  // only). Avoid rendering an impossible "#10 of 9" - say "Last" so
  // the briefing still reads as a real position.
  const headline =
    typeof rank === "number" && totalInCohort
      ? rank > totalInCohort
        ? "Last"
        : `#${rank} of ${totalInCohort}`
      : `Score ${Math.round(score)}`;
  const sub =
    typeof rank === "number" && totalInCohort
      ? `Score ${Math.round(score)}`
      : null;
  let footnote: string | null = null;
  let footTone: "positive" | "warn" | "neutral" = "neutral";
  if (typeof median === "number") {
    const delta = score - median;
    if (Math.abs(delta) < 1) {
      footnote = `At the cohort median (${Math.round(median)})`;
    } else if (delta > 0) {
      footnote = `+${delta.toFixed(1)} vs median`;
      footTone = "positive";
    } else {
      footnote = `${delta.toFixed(1)} vs median`;
      footTone = "warn";
    }
  }
  return { headline, sub, footnote, footTone };
}

function pickWeakestDim(
  dimensions: DimensionResult[],
  median: number,
): { key: string; label: string; score: number; gap: number } | null {
  if (!dimensions || dimensions.length === 0) return null;
  const ranked = dimensions
    .filter((d) => !isFreshnessUnknown(d))
    .map((d) => {
      const key = (d.key ?? d.dimension) as string;
      const score = (d.home_score ?? d.score ?? 0) as number;
      return {
        key,
        score,
        gap: median - score,
        label:
          d.label ??
          (key in DIMENSION_LABELS
            ? DIMENSION_LABELS[key as DimensionKey]
            : key),
      };
    })
    .filter((d) => Number.isFinite(d.score));
  if (ranked.length === 0) return null;
  const weakest = [...ranked].sort((a, b) => a.score - b.score)[0];
  if (weakest.gap < 5) return null;
  return weakest;
}
