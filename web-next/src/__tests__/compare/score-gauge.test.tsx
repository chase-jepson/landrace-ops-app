import { describe, expect, it } from "vitest";
import { render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { ScoreGauge } from "@/components/compare/ScoreGauge";

// PR 3.6 (refs #152): when median/best both sit at 100, the combined
// "median = best 100" label was centered via left:100% + translate(-50%),
// painting half of itself off the right edge of the gauge. The fix
// edge-clamps the label so values >=90% anchor right:0 and values <=10%
// anchor left:0, leaving the centered-via-translate behavior in the middle.

describe("ScoreGauge - edge-clamped tick labels (PR 3.6)", () => {
  it("anchors the combined median=best label to the right edge when both sit at 100", () => {
    const { getByTestId } = render(
      <ScoreGauge score={100} cohortMedian={100} topPerformerScore={100} />,
    );
    const label = getByTestId("score-gauge-label-combined") as HTMLSpanElement;
    expect(label.style.right).toBe("0%");
    // Centered-via-translate behavior must NOT apply at the right edge.
    expect(label.style.transform).toBe("");
    expect(label.style.left).toBe("");
  });

  it("anchors the median label to the left edge when median sits at 0", () => {
    const { getByTestId } = render(
      <ScoreGauge score={50} cohortMedian={1} topPerformerScore={90} />,
    );
    const label = getByTestId("score-gauge-label-median") as HTMLSpanElement;
    expect(label.style.left).toBe("0%");
    expect(label.style.transform).toBe("");
    expect(label.style.right).toBe("");
  });

  it("centers the median label via translate(-50%) for mid-range values", () => {
    const { getByTestId } = render(
      <ScoreGauge score={70} cohortMedian={50} topPerformerScore={85} />,
    );
    const label = getByTestId("score-gauge-label-median") as HTMLSpanElement;
    expect(label.style.left).toBe("50%");
    expect(label.style.transform).toContain("translateX(-50%)");
  });

  it("anchors the best label to the right edge when top performer scores 99", () => {
    const { getByTestId } = render(
      <ScoreGauge score={70} cohortMedian={50} topPerformerScore={99} />,
    );
    const label = getByTestId("score-gauge-label-best") as HTMLSpanElement;
    expect(label.style.right).toBe("0%");
    expect(label.style.transform).toBe("");
  });

  // PR 3.7 (refs #152) item #4: when score, median, and best all sit at
  // 100 the combined "median = best 100" label must edge-clamp to the
  // right (right:0%, no translate) just like the median=best=100 case.
  // Previously the helper was bypassed inside the valuesMatch branch
  // and the label clipped past the right edge of the gauge.
  it("anchors the combined label to the right edge when score, median, and best all sit at 100", () => {
    const { getByTestId } = render(
      <ScoreGauge score={100} cohortMedian={100} topPerformerScore={100} />,
    );
    const label = getByTestId("score-gauge-label-combined") as HTMLSpanElement;
    expect(label.style.right).toBe("0%");
    expect(label.style.transform).toBe("");
    expect(label.style.left).toBe("");
  });
});

// PR 3.7 (refs #152) item #9: when score, median, and best are all
// equal, the existing branch rendered the combined "median = best N"
// label in mint. Mint reads as "you're winning" but at parity (delta
// 0) the home is not above the cohort median, so the green is
// misleading. Render mint only when the home is strictly above the
// cohort median; otherwise use the secondary text color.
describe("ScoreGauge - parity coloring on combined median=best label (PR 3.7)", () => {
  it("renders the combined label in mint when home strictly beats the cohort", () => {
    const { getByTestId } = render(
      <ScoreGauge score={75} cohortMedian={60} topPerformerScore={60} />,
    );
    const label = getByTestId("score-gauge-label-combined") as HTMLSpanElement;
    expect(label.className).toMatch(/text-mint/);
    expect(label.className).not.toMatch(/text-text-secondary/);
  });

  it("renders the combined label in neutral text when home is at parity (delta=0)", () => {
    const { getByTestId } = render(
      <ScoreGauge score={58} cohortMedian={58} topPerformerScore={58} />,
    );
    const label = getByTestId("score-gauge-label-combined") as HTMLSpanElement;
    expect(label.className).toMatch(/text-text-secondary/);
    expect(label.className).not.toMatch(/text-mint/);
  });

  it("renders the combined label in neutral text when home is below the cohort", () => {
    const { getByTestId } = render(
      <ScoreGauge score={40} cohortMedian={58} topPerformerScore={58} />,
    );
    const label = getByTestId("score-gauge-label-combined") as HTMLSpanElement;
    expect(label.className).toMatch(/text-text-secondary/);
    expect(label.className).not.toMatch(/text-mint/);
  });
});
