import { describe, expect, it } from "vitest";
import { computeProjection } from "@/lib/compare/projection";
import type { ImprovementEntry } from "@/lib/compare/report";

/**
 * PR 1.2 — projection drift regression tests. Closes #220, #233.
 *
 * The drift case (#233): overall_score
 * 38.7, lift 13.78. Without the helper, `Math.round(38.7 + 13.78)` gives
 * 52, while the executive
 * summary's path produces 53. With the helper, both paths must agree.
 */

function imp(estimated_impact: number, id = "imp"): ImprovementEntry {
  return {
    id,
    title: `Action ${id}`,
    estimated_impact,
    severity: "medium",
    dimension: "content_quality",
  };
}

describe("computeProjection", () => {
  it("drift case (#233): 38.7 + 13.8 lift -> current 39, projected 53", () => {
    const improvements = [imp(7.0, "a"), imp(4.5, "b"), imp(2.3, "c")];
    const result = computeProjection(38.7, improvements);
    expect(result.totalLift).toBe(13.8);
    expect(result.currentScoreRounded).toBe(39);
    expect(result.projectedScoreRounded).toBe(53);
  });

  it("lift split that hits IEEE float drift -> still 39, 53", () => {
    // 3.4 + 3.4 + 3.4 + 3.6 = 13.8, but raw sum is 13.799999999999999.
    const improvements = [imp(3.4, "a"), imp(3.4, "b"), imp(3.4, "c"), imp(3.6, "d")];
    const result = computeProjection(38.7, improvements);
    expect(result.totalLift).toBe(13.8);
    expect(result.projectedScoreRounded).toBe(53);
  });

  it("rounding case (#220): displayed lift equals sum of card lifts at 1dp", () => {
    // Cards displayed: +1.6, +1.6, +1.5 = +4.7 (not +4 or +4.76)
    const improvements = [imp(1.6, "a"), imp(1.6, "b"), imp(1.5, "c")];
    const result = computeProjection(60, improvements);
    expect(result.totalLift).toBe(4.7);
    expect(result.projectedScoreRounded).toBe(65); // 60 + 4.7 = 64.7 -> 65
  });

  it("caps projected score at 100", () => {
    const improvements = [imp(50, "a")];
    const result = computeProjection(95, improvements);
    expect(result.projectedScore).toBe(100);
    expect(result.projectedScoreRounded).toBe(100);
  });

  it("handles empty improvements (no lift)", () => {
    const result = computeProjection(72.4, []);
    expect(result.totalLift).toBe(0);
    expect(result.currentScoreRounded).toBe(72);
    expect(result.projectedScoreRounded).toBe(72);
  });

  it("ignores improvements with no estimated_impact", () => {
    const improvements: ImprovementEntry[] = [
      imp(3.5, "a"),
      { id: "no-impact", title: "Nothing" },
    ];
    const result = computeProjection(50, improvements);
    expect(result.totalLift).toBe(3.5);
    expect(result.projectedScoreRounded).toBe(54); // 50 + 3.5 = 53.5 -> 54
  });
});
