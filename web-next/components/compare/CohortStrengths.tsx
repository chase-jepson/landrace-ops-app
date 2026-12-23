import type { ReactElement } from "react";
import {
  DIMENSION_LABELS,
  formatScore,
  isFreshnessUnknown,
  type DimensionKey,
  type DimensionResult,
} from "@/lib/compare/report";

export interface CohortStrengthsProps {
  dimensions: DimensionResult[];
}

/**
 * CohortStrengths: surfaces the top performer per dimension across the
 * cohort. Lets the operator answer "if I want to be best at metadata
 * completeness, who is doing it well in my market?"
 *
 * Iteration 43 (#46 follow-on): groups dim cards into a 2-column matrix
 * of "Best at X: <competitor name> (score)". Filters out dims where
 * top performer score doesn't meaningfully exceed the home score.
 */
export function CohortStrengths({
  dimensions,
}: CohortStrengthsProps): ReactElement | null {
  // Pick dims where a top performer is named AND beats home by >= 5 pts.
  const cards = dimensions
    .filter((d) => !isFreshnessUnknown(d))
    .map((d) => {
      const key = (d.key ?? d.dimension) as DimensionKey | undefined;
      const home = d.home_score ?? d.score ?? 0;
      const top = d.top_performer;
      if (!key || !top || top.score - home < 5) return null;
      return {
        key,
        label: DIMENSION_LABELS[key] ?? String(d.dimension ?? key),
        homeScore: home,
        topName: top.name,
        topScore: top.score,
        gap: top.score - home,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 6);

  if (cards.length === 0) return null;

  return (
    <section
      className="flex flex-col gap-3"
      data-testid="cohort-strengths"
      aria-label="Where competitors lead"
    >
      <header className="flex flex-col gap-1">
        <h3 className="text-base font-semibold leading-6 text-text-primary">
          Where competitors lead
        </h3>
        <p className="text-xs leading-5 text-text-secondary">
          The cohort top performer per dimension where you trail by 5+ points.
          Study what they&apos;re doing differently.
        </p>
      </header>
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {cards.map((c) => {
          // Issue #70: cards are visually weighted by gap size so the
          // largest threats catch the eye first. Big gaps get a warn-
          // tinted accent border (using the project's --color-warning
          // token so the tone re-themes cleanly across all four themes),
          // mid gaps a lighter tint, small gaps neutral.
          const accent =
            c.gap >= 30
              ? "border-warning/50 bg-warning/5"
              : c.gap >= 15
              ? "border-warning/30 bg-bg-elevated"
              : "border-border bg-bg-elevated";
          return (
            <li
              key={c.key}
              className={`flex flex-col gap-2 rounded-[var(--radius-card)] border p-4 ${accent}`}
            >
              <div className="text-xs leading-5 text-text-secondary uppercase tracking-wide">
                Best at {c.label.toLowerCase()}
              </div>
              <div className="text-sm font-medium leading-6 text-text-primary">
                {c.topName}
              </div>
              <div className="flex items-center gap-2 text-xs leading-5 text-text-secondary tabular-nums">
                <span>
                  Their score:{" "}
                  <span className="text-mint">{formatScore(c.topScore)}</span>
                </span>
                <span aria-hidden>-</span>
                <span>You: {formatScore(c.homeScore)}</span>
                <span className="ml-auto rounded-[var(--radius-pill)] bg-bg-base px-2 py-0.5">
                  Gap {c.gap.toFixed(1)}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
