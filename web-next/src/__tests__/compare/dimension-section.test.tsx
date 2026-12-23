import { describe, expect, it } from "vitest";
import { render, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { DimensionSection } from "@/components/compare/DimensionSection";
import type {
  DimensionResult,
  ImprovementEntry,
} from "@/lib/compare/report";

// PR 3.1 (refs #152): DimensionSection renders one dimension as a
// stand-alone section so PR 3.2 can split the 8 dims across tabs and
// PR 3.3 can give each its own PDF page. The component is purely
// presentational. Each test below maps to one "section" the spec
// requires top-to-bottom: heading + anchor, score visual, evidence
// list, filtered improvements, action-plan link.

function makeDim(overrides: Partial<DimensionResult> = {}): DimensionResult {
  return {
    key: "content_quality",
    label: "Content quality",
    home_score: 78,
    cohort_median: 65,
    top_performer: { name: "Best Co", score: 92 },
    weight: 0.23,
    evidence: {
      total: 120,
      good_content_count: 80,
      avg_desc_length: 142.4,
    },
    ...overrides,
  };
}

function makeImprovement(
  overrides: Partial<ImprovementEntry> = {},
): ImprovementEntry {
  return {
    id: "imp-1",
    dimension: "content_quality",
    title: "Add descriptions to 40 SKUs",
    observation: "40 SKUs have no description.",
    action: "Write 50+ char descriptions for each.",
    estimated_impact: 1.8,
    severity: "medium",
    ...overrides,
  };
}

describe("DimensionSection", () => {
  it("renders all 5 sections: heading, score, evidence, improvements, action-plan link", () => {
    const dim = makeDim();
    const improvements = [makeImprovement()];
    const { container, getByRole, getByTestId } = render(
      <DimensionSection dimension={dim} improvements={improvements} />,
    );

    // 1. Heading is an h2 with anchor id.
    const heading = getByRole("heading", { level: 2, name: /content quality/i });
    expect(heading).toBeInTheDocument();
    expect(heading.id).toBe("dim-content_quality");

    // 2. Score visual.
    expect(container.querySelector('[data-testid="score-gauge-track"]'))
      .toBeInTheDocument();

    // 3. Evidence list (humanized keys + formatted values).
    const evidence = getByTestId("dimension-section-evidence");
    expect(evidence.textContent).toMatch(/Total/i);
    expect(evidence.textContent).toMatch(/120/);
    // PR 3.8 (refs #152): the avg_desc_length key is now humanized
    // through the override map to "Avg description length" so the
    // PDF doesn't print the abbreviated "desc".
    expect(evidence.textContent).toMatch(/Avg description length/i);
    // 142.4 is already 1dp, must round/format to <=2 decimals.
    expect(evidence.textContent).toMatch(/142\.4/);

    // 4. Improvements (filtered to this dimension).
    const improvementsList = getByTestId("dimension-section-improvements");
    expect(
      within(improvementsList).getAllByTestId("improvement-card").length,
    ).toBe(1);

    // 5. "See full action plan ->" link to the improvements tab.
    const link = container.querySelector('a[href="?tab=improvements"]');
    expect(link).toBeInTheDocument();
    expect(link?.textContent ?? "").toMatch(/full action plan/i);
  });

  it("filters improvements by dimension key", () => {
    const dim = makeDim({ key: "polish_hygiene", label: "Polish & Hygiene" });
    const improvements: ImprovementEntry[] = [
      makeImprovement({ id: "i-1", dimension: "polish_hygiene" }),
      makeImprovement({ id: "i-2", dimension: "content_quality" }),
      makeImprovement({ id: "i-3", dimension: "polish_hygiene" }),
    ];
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={improvements} />,
    );
    const list = getByTestId("dimension-section-improvements");
    expect(within(list).getAllByTestId("improvement-card").length).toBe(2);
  });

  it("filters improvements by `dimension` field when key is missing", () => {
    // Backend writes `dimension` (string), not `key`. Component must match
    // either side for legacy + new-shape report blobs to both work.
    const dim = makeDim({
      key: undefined,
      dimension: "merchandising",
      label: "Merchandising",
    });
    const improvements: ImprovementEntry[] = [
      makeImprovement({ id: "i-1", dimension: "merchandising" }),
      makeImprovement({ id: "i-2", dimension: "polish_hygiene" }),
    ];
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={improvements} />,
    );
    const list = getByTestId("dimension-section-improvements");
    expect(within(list).getAllByTestId("improvement-card").length).toBe(1);
  });

  it("renders empty-state copy when no improvements match the dimension", () => {
    const dim = makeDim();
    const improvements: ImprovementEntry[] = [
      makeImprovement({ dimension: "polish_hygiene" }),
    ];
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={improvements} />,
    );
    const list = getByTestId("dimension-section-improvements");
    expect(list.textContent).toMatch(/no specific recommendations/i);
    expect(list.textContent).toMatch(/on par with or above your cohort/i);
  });

  it("handles missing evidence gracefully (empty object)", () => {
    const dim = makeDim({ evidence: {} });
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={[]} />,
    );
    const evidence = getByTestId("dimension-section-evidence");
    // No throw, no thrash. Either show a placeholder or show nothing.
    expect(evidence).toBeInTheDocument();
  });

  it("formats numbers to at most 2 decimals, booleans as Yes/No, and skips null/undefined", () => {
    const dim = makeDim({
      evidence: {
        ratio: 0.123456,
        flag_present: true,
        flag_absent: false,
        nope: null,
        gone: undefined,
        whole: 7,
      },
    });
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={[]} />,
    );
    const ev = getByTestId("dimension-section-evidence");
    expect(ev.textContent).toMatch(/0\.12/);
    expect(ev.textContent).toMatch(/Yes/);
    expect(ev.textContent).toMatch(/No/);
    expect(ev.textContent).toMatch(/7/);
    expect(ev.textContent).not.toMatch(/nope/i);
    expect(ev.textContent).not.toMatch(/gone/i);
  });

  it("renders nested object/array evidence as a compact bulleted breakdown", () => {
    const dim = makeDim({
      evidence: {
        missing_by_field: { brand: 12, size: 4 },
        distinct_categories: ["flower", "vape", "edible"],
      },
    });
    const { getByTestId } = render(
      <DimensionSection dimension={dim} improvements={[]} />,
    );
    const ev = getByTestId("dimension-section-evidence");
    expect(ev.textContent).toMatch(/brand/i);
    expect(ev.textContent).toMatch(/12/);
    expect(ev.textContent).toMatch(/flower/);
  });

  it("anchor id falls back to the `dimension` string when `key` is missing", () => {
    const dim = makeDim({
      key: undefined,
      dimension: "freshness_activity",
      label: "Menu Sync Hygiene",
    });
    const { getByRole } = render(
      <DimensionSection dimension={dim} improvements={[]} />,
    );
    const heading = getByRole("heading", { level: 2 });
    expect(heading.id).toBe("dim-freshness_activity");
  });

  // PR 5.13 (#280): internal scoring rubric fields must not leak into the
  // operator-facing evidence panel. Hidden keys cover scoring internals
  // (bonus, *_score subcomponents) and duplicate listings (real_categories
  // vs distinct_categories).
  describe("PR 5.13: internal scoring-rubric fields are hidden", () => {
    it("hides bonus, internal sub-scores, duplicate category lists, and stale counters", () => {
      const dim = makeDim({
        evidence: {
          // Truly operator-actionable signals - must remain visible.
          total: 269,
          good_content_count: 49,
          avg_desc_length: 30.4,
          // Internal rubric internals - must be hidden.
          bonus: 25,
          bonus_points: 25,
          min_skus_per_category: 3,
          placeholder_categories: ["topical"],
          real_categories: ["accessory", "concentrate", "edible"],
          name_bad: 0,
          placeholder_hits: 0,
          sizes_by_category: { vape: 3, edible: 3 },
          // Sub-component scores still surface per PR 3.8 (#264).
          thc_score: 66.67,
          branded_score: 20.07,
          variety_score: 33.46,
          instock_score: 100,
          recency_score: 100,
        },
      });
      const { container } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const evidence = container.querySelector(
        '[data-testid="dimension-section-evidence"]',
      );
      const text = evidence?.textContent ?? "";
      // Visible signals are still rendered.
      expect(text).toContain("Total products");
      expect(text).toContain("269");
      expect(text).toContain("Products with good content");
      expect(text).toContain("Avg description length");
      // Sub-component scores still surface per PR 3.8 (#264).
      expect(text).toMatch(/THC score/);
      expect(text).toMatch(/Branded score/);
      expect(text).toMatch(/Variety score/);
      expect(text).toMatch(/Recency score/);
      expect(text).toMatch(/Instock score|In-stock score/);
      // Hidden signals never reach the DOM.
      expect(text).not.toMatch(/Bonus points/i);
      expect(text).not.toMatch(/Real categories/);
      expect(text).not.toMatch(/Min skus per category/);
      expect(text).not.toMatch(/Placeholder categories/);
      expect(text).not.toMatch(/Bad product names/);
      expect(text).not.toMatch(/Placeholder copy hits/);
      expect(text).not.toMatch(/Sizes by category/);
    });

    it("renders the no-inputs fallback when every key is in the denylist", () => {
      const dim = makeDim({
        evidence: {
          bonus: 25,
          bonus_points: 25,
          min_skus_per_category: 3,
        },
      });
      const { container } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      expect(container.textContent).toMatch(
        /No additional inputs surfaced for this dimension/,
      );
    });
  });

  it("does not emit em-dashes (load-bearing copy rule)", () => {
    const dim = makeDim();
    const { container } = render(
      <DimensionSection
        dimension={dim}
        improvements={[makeImprovement({ dimension: "polish_hygiene" })]}
      />,
    );
    expect(container.textContent).not.toMatch(/[—–]/);
  });

  // PR 3.8 (refs #152): evidence keys with acronyms / abbreviations
  // (COA, THC, desc, pct) need an explicit override so the renderer
  // never prints "Coa hint count" or "Thc ratio" - those read as
  // bugs to operators.
  describe("PR 3.8: evidence key humanization overrides", () => {
    it("renders COA acronym in caps for coa_hint_count and coa_ratio", () => {
      const dim = makeDim({
        evidence: {
          coa_hint_count: 12,
          coa_ratio: 0.42,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/COA references/);
      expect(ev.textContent).toMatch(/COA ratio/);
      // Lower-cased "coa" should never leak into the rendered label.
      expect(ev.textContent).not.toMatch(/Coa /);
    });

    it("renders THC acronym in caps for thc_ratio / thc_score / thc_disclosed_count / thc_band_coverage", () => {
      const dim = makeDim({
        evidence: {
          thc_ratio: 0.73,
          thc_score: 88,
          thc_disclosed_count: 200,
          thc_band_coverage: 0.5,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/THC ratio/);
      expect(ev.textContent).toMatch(/THC score/);
      expect(ev.textContent).toMatch(/THC disclosed count/);
      expect(ev.textContent).toMatch(/THC band coverage/);
      expect(ev.textContent).not.toMatch(/Thc /);
    });

    it("expands abbreviations (desc, pct) in the canonical labels", () => {
      const dim = makeDim({
        evidence: {
          avg_desc_length: 142.4,
          avg_delta_pct: -4.38,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/Avg description length/);
      expect(ev.textContent).toMatch(/Avg delta/);
      expect(ev.textContent).not.toMatch(/Avg desc length/);
    });

    it("prefixes ratio fields and renders them as percents (instock_ratio, branded_ratio)", () => {
      const dim = makeDim({
        evidence: {
          instock_ratio: 1,
          branded_ratio: 0.33,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/In-stock ratio/);
      expect(ev.textContent).toMatch(/Branded ratio/);
      expect(ev.textContent).toMatch(/100%/);
      expect(ev.textContent).toMatch(/33%/);
    });
  });

  // PR 3.8 (refs #152): percent / ratio fields without a unit suffix
  // (e.g. "Branded ratio: 0.33") read as raw decimals to operators.
  // The format map in DimensionSection appends % to known fields.
  describe("PR 3.8: percent / ratio formatting", () => {
    it("formats *_ratio fields as percents (decimal -> NN%)", () => {
      const dim = makeDim({
        evidence: {
          coa_ratio: 0.12,
          thc_ratio: 0.5,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/12%/);
      expect(ev.textContent).toMatch(/50%/);
    });

    it("formats avg_delta_pct as a signed percent (already in percent units)", () => {
      const dim = makeDim({
        evidence: {
          avg_delta_pct: -4.38,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      expect(ev.textContent).toMatch(/-4\.38%/);
    });

    it("does not append % to score fields like recency_score / instock_score", () => {
      const dim = makeDim({
        evidence: {
          recency_score: 87,
          instock_score: 92,
        },
      });
      const { getByTestId } = render(
        <DimensionSection dimension={dim} improvements={[]} />,
      );
      const ev = getByTestId("dimension-section-evidence");
      // Score fields are 0-100 composites, not percents - no % suffix.
      expect(ev.textContent).toMatch(/Recency score/);
      expect(ev.textContent).toMatch(/Instock score|In-stock score/);
      // Match the score values without a trailing %.
      expect(ev.textContent).toMatch(/87(?!%)/);
      expect(ev.textContent).toMatch(/92(?!%)/);
    });
  });

  it("says that a CSV menu's freshness can't be judged and gives no advice", () => {
    const dim = makeDim({
      key: "freshness_activity",
      label: undefined,
      evidence: {
        age_hours: null,
        instock_ratio: null,
        recency_score: 30,
        instock_signal_unavailable: true,
      },
    });
    const { container, queryByTestId } = render(
      <DimensionSection dimension={dim} improvements={[]} />,
    );
    expect(container.textContent).toMatch(/can't judge freshness from a CSV menu/);
    expect(container.textContent).not.toMatch(/recency/i);
    expect(queryByTestId("dimension-section-improvements")).toBeNull();
  });
});
