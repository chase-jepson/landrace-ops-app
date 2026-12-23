import type { ReactElement } from "react";
import type { HeadlineInsight } from "@/lib/compare/report";

export interface HeadlineInsightsProps {
  insights: HeadlineInsight[];
}

/**
 * PR 5.9 (#281): older persisted runs may carry rank insights with an
 * impossible "#N of M" combo (N > M) when home scored below every
 * cohort competitor. The executor fix prevents new runs from emitting
 * that headline, but the persisted JSON for runs scored before the fix
 * cannot be retroactively rewritten. Defensively reframe the headline
 * at render time so the impossible string never reaches a reader.
 */
function sanitizeInsightHeadline(insight: HeadlineInsight): HeadlineInsight {
  if (insight.kind !== "rank") return insight;
  const match = insight.headline?.match(/#(\d+) of (\d+)/);
  if (!match) return insight;
  const rank = Number(match[1]);
  const total = Number(match[2]);
  if (!Number.isFinite(rank) || !Number.isFinite(total)) return insight;
  if (rank <= total) return insight;
  // Rank exceeds the denominator: reword to a textual position so the
  // operator does not see "#10 of 9" math.
  return {
    ...insight,
    headline: `You score below every one of the ${total} cohort competitors`,
  };
}

/**
 * HeadlineInsights: top-of-report bullet cards. The 3-5 most striking
 * patterns from the report blob (catalog size, pricing posture, rank)
 * surfaced before the operator drills into per-dimension detail.
 *
 * Iteration 36 (#46 follow-on): this is the "story" of the menu vs the
 * cohort. Tone-coded backgrounds (positive = mint, negative = subtle
 * warning, neutral = elevated) so the operator absorbs the gist at a
 * glance before reading anything else.
 */
export function HeadlineInsights({
  insights,
}: HeadlineInsightsProps): ReactElement | null {
  if (insights.length === 0) return null;
  return (
    <section
      className="flex flex-col gap-3"
      data-testid="headline-insights"
      aria-label="Headline insights"
    >
      <h3 className="text-sm font-semibold text-text-primary">
        At a glance
      </h3>
      <ul className="flex flex-col gap-2">
        {insights.map((rawIns, i) => {
          const ins = sanitizeInsightHeadline(rawIns);
          return (
            <li
              key={`${ins.kind}-${i}`}
              className={`rounded-[var(--radius-card)] border px-4 py-3 ${TONE_CLASSES[ins.tone] ?? TONE_CLASSES.neutral}`}
            >
              <div className="text-sm font-semibold leading-6 text-text-primary">
                {ins.headline}
              </div>
              <div className="mt-1 text-sm leading-6 text-text-secondary">
                {ins.detail}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// Issue #84: card emphasis is rule-driven now.
//   positive -> mint-soft fill + mint border
//   negative -> elevated fill + warn-tinted left edge for the eye
//   neutral  -> elevated fill + plain border
// Same border weight everywhere so the row reads as a list, not three
// random treatments.
const TONE_CLASSES: Record<HeadlineInsight["tone"], string> = {
  positive: "border-mint/40 bg-mint-soft",
  negative: "border-border bg-bg-elevated border-l-[3px] border-l-amber-500/60",
  neutral: "border-border bg-bg-elevated",
};
