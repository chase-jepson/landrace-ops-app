import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { AssortmentCoverageView } from "@/components/compare/AssortmentCoverageView";
import type { AssortmentRow } from "@/lib/compare/report";

function makeRow(overrides: Partial<AssortmentRow> = {}): AssortmentRow {
  return {
    category: "flower",
    unit_label: "$/g",
    sample_size: 80,
    sufficient_sample: true,
    thresholds: { good_max: 8.5, better_max: 13.2 },
    home_counts: { good: 4, better: 12, best: 0 },
    cohort_counts: { good: 60, better: 240, best: 90 },
    missing_tiers: ["best"],
    ...overrides,
  };
}

describe("AssortmentCoverageView", () => {
  it("renders empty-state when no rows", () => {
    render(<AssortmentCoverageView rows={[]} />);
    expect(screen.getByText(/Re-run the scan/)).toBeInTheDocument();
  });

  it("renders home and cohort counts per tier", () => {
    render(<AssortmentCoverageView rows={[makeRow()]} />);
    // Three cells render "X you / Y cohort" strings.
    expect(screen.getByText("4 you / 60 cohort")).toBeInTheDocument();
    expect(screen.getByText("12 you / 240 cohort")).toBeInTheDocument();
    expect(screen.getByText("0 you / 90 cohort")).toBeInTheDocument();
  });

  it("flags missing tiers in the gap column", () => {
    render(<AssortmentCoverageView rows={[makeRow()]} />);
    expect(screen.getByText(/Missing Best/)).toBeInTheDocument();
  });

  it("shows full-coverage badge when no missing tiers", () => {
    render(
      <AssortmentCoverageView
        rows={[
          makeRow({
            home_counts: { good: 4, better: 12, best: 2 },
            missing_tiers: [],
          }),
        ]}
      />,
    );
    expect(screen.getByText(/Full coverage/)).toBeInTheDocument();
  });

  it("shows insufficient-sample placeholder when sample is too small", () => {
    render(
      <AssortmentCoverageView
        rows={[
          makeRow({
            sufficient_sample: false,
            sample_size: 12,
            thresholds: null,
          }),
        ]}
      />,
    );
    expect(screen.getByText(/More cohort data needed/)).toBeInTheDocument();
    // No tier counts should render for this row.
    expect(screen.queryByText(/you \/ /)).not.toBeInTheDocument();
  });

  it("renders threshold band copy with the unit label", () => {
    render(<AssortmentCoverageView rows={[makeRow()]} />);
    // The Better tier should show its band as "$/g $8.50-$13.20"
    expect(screen.getByText(/\$8\.50-\$13\.20/)).toBeInTheDocument();
  });
});
