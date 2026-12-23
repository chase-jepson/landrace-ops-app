import type { ImprovementEntry } from "@/lib/compare/report";

/**
 * Single source of truth for the "after plan" projection numbers shown
 * across the Market Scan paid report (cover, executive summary, action
 * plan, PDF). Closes #220, #233.
 *
 * Why this lives in one place:
 *
 * Before this helper, two call sites computed the projection
 * independently and produced contradictory numbers. ActionPlan did
 * `Math.round(homeScore + totalImpact)`, while PrintExecutiveSummary did
 * `Math.round(homeScore)` then added totalImpact and rounded again.
 * Floating-point drift around half-rounding (a sum that should end in .5
 * can land just below it, and `Math.round` then rounds down) meant the
 * same payload could show two different scores in two panels.
 *
 * Rounding rule: round the current score first, sum lifts to a single
 * decimal, then round once at the end. This matches the natural reading
 * order of the report ("today X, lift +Y, after Z") and removes the
 * float-drift trap.
 */

const MAX_SCORE = 100;

export interface ScoreProjection {
  /** Sum of estimated_impact across improvements, rounded to 1 decimal. */
  totalLift: number;
  /** Raw overall_score, untouched. */
  currentScore: number;
  /** Raw projected score (currentScoreRounded + totalLift, capped at 100). */
  projectedScore: number;
  /** Display value for "today" — round(overall_score). */
  currentScoreRounded: number;
  /** Display value for "after plan" — guaranteed equal to
   *  currentScoreRounded + totalLift, then rounded. */
  projectedScoreRounded: number;
}

export function computeProjection(
  overallScore: number,
  improvements: ReadonlyArray<ImprovementEntry>,
): ScoreProjection {
  const rawLift = improvements.reduce(
    (acc, imp) => acc + (imp.estimated_impact ?? 0),
    0,
  );
  // Round to 1 decimal so what we display ("+15.8") is the same value
  // we add to currentScore. Without this round, the underlying float
  // could be 15.799999... which then makes `currentScore + lift` drift
  // away from `roundedCurrent + roundedLift`.
  const totalLift = Math.round(rawLift * 10) / 10;
  const currentScoreRounded = Math.round(overallScore);
  const projectedScore = Math.min(MAX_SCORE, currentScoreRounded + totalLift);
  const projectedScoreRounded = Math.round(projectedScore);
  return {
    totalLift,
    currentScore: overallScore,
    projectedScore,
    currentScoreRounded,
    projectedScoreRounded,
  };
}
