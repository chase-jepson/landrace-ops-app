import { describe, expect, it, beforeAll } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CategoryBreakdownTable } from "@/components/compare/CategoryBreakdownTable";
import { BrandShelfView } from "@/components/compare/BrandShelfView";
import type {
  CohortSummary,
  HomeSummary,
  LeaderboardRow,
} from "@/lib/compare/report";

beforeAll(() => {
  // jsdom doesn't implement matchMedia.
  if (!window.matchMedia) {
    window.matchMedia = (() => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
  }
});

const home: HomeSummary = {
  product_count: 1500,
  category_breakdown: {
    flower: {
      count: 500,
      avg_price_cents: 4500,
      min_price_cents: 1000,
      max_price_cents: 9000,
      median_price_cents: 4200,
      avg_thc_pct: 22.5,
      brand_count: 30,
      in_stock_pct: 100,
      image_coverage_pct: 95,
      size_coverage_pct: 92,
      desc_coverage_pct: 100,
    },
    edible: {
      count: 50,
      avg_price_cents: 2500,
      min_price_cents: 1500,
      max_price_cents: 4000,
      median_price_cents: 2400,
      avg_thc_pct: null,
      brand_count: 8,
      in_stock_pct: 90,
      image_coverage_pct: 100,
      size_coverage_pct: 80,
      desc_coverage_pct: 100,
    },
  },
  top_brands: [
    { brand: "Examplevape", count: 80 },
    { brand: "Example Banner", count: 50 },
  ],
};

const cohort: CohortSummary = {
  cohort_size: 10,
  avg_product_count: 800,
  median_product_count: 750,
  max_product_count: 1500,
  unique_brand_count: 200,
  category_avg: {
    flower: {
      avg_count: 400,
      avg_price_cents: 4000,
      avg_thc_pct: 21.0,
    },
    edible: {
      avg_count: 100,
      avg_price_cents: 2300,
      avg_thc_pct: null,
    },
    vape: {
      avg_count: 200,
      avg_price_cents: 3500,
      avg_thc_pct: null,
    },
  },
};

describe("CategoryBreakdownTable", () => {
  it("renders home + cohort metrics for each category", () => {
    render(<CategoryBreakdownTable home={home} cohort={cohort} />);
    expect(screen.getByText("Flower")).toBeInTheDocument();
    expect(screen.getByText("Edibles")).toBeInTheDocument();
    expect(screen.getByText("Vape")).toBeInTheDocument();
  });

  it("flags categories the home doesn't carry as Not carried", () => {
    render(<CategoryBreakdownTable home={home} cohort={cohort} />);
    // Vape is in cohort but not in home_breakdown - should show Not carried.
    // Iter 33 added a summary-stat row, so the label appears twice (stat +
    // badge). At least one match is sufficient.
    expect(screen.getAllByText("Not carried").length).toBeGreaterThan(0);
  });

  it("renders empty-state when no data", () => {
    render(<CategoryBreakdownTable home={undefined} cohort={undefined} />);
    expect(
      screen.getByText(/Category breakdown unavailable/),
    ).toBeInTheDocument();
  });

  // PR 5.2 (#176): edibles and other mg-based categories must NOT render a
  // THC% number. Shoppers measure potency in mg per serving on those
  // categories, so "Your avg THC: 11.7%" is junk.
  describe("PR 5.2 (#176): edibles + mg-based category THC suppression", () => {
    it("shows 'n/a (mg)' instead of THC% for edibles when dose_unit=mg", () => {
      const mgHome: HomeSummary = {
        category_breakdown: {
          edible: {
            count: 50,
            avg_price_cents: 2500,
            min_price_cents: 1500,
            max_price_cents: 4000,
            median_price_cents: 2400,
            avg_thc_pct: 11.7,
            dose_unit: "mg",
            brand_count: 8,
            in_stock_pct: 90,
            image_coverage_pct: 100,
            size_coverage_pct: 80,
            desc_coverage_pct: 100,
          },
        },
      };
      const mgCohort: CohortSummary = {
        cohort_size: 10,
        category_avg: {
          edible: {
            avg_count: 100,
            avg_price_cents: 2300,
            avg_thc_pct: 32.3,
            dose_unit: "mg",
          },
        },
      };
      render(<CategoryBreakdownTable home={mgHome} cohort={mgCohort} />);
      // The junk THC% numbers must NOT appear anywhere in the rendered row.
      expect(screen.queryByText(/11\.7%/)).not.toBeInTheDocument();
      expect(screen.queryByText(/32\.3%/)).not.toBeInTheDocument();
      // The mg-friendly placeholder is rendered in both home + cohort cells.
      expect(screen.getAllByText(/n\/a \(mg\)/).length).toBeGreaterThanOrEqual(2);
    });

    it("renders THC% normally for flower (dose_unit=pct)", () => {
      const pctHome: HomeSummary = {
        category_breakdown: {
          flower: {
            count: 500,
            avg_price_cents: 4500,
            min_price_cents: 1000,
            max_price_cents: 9000,
            median_price_cents: 4200,
            avg_thc_pct: 22.5,
            dose_unit: "pct",
            brand_count: 30,
            in_stock_pct: 100,
            image_coverage_pct: 95,
            size_coverage_pct: 92,
            desc_coverage_pct: 100,
          },
        },
      };
      const pctCohort: CohortSummary = {
        cohort_size: 10,
        category_avg: {
          flower: {
            avg_count: 400,
            avg_price_cents: 4000,
            avg_thc_pct: 21.0,
            dose_unit: "pct",
          },
        },
      };
      render(<CategoryBreakdownTable home={pctHome} cohort={pctCohort} />);
      expect(screen.getByText(/22\.5%/)).toBeInTheDocument();
      expect(screen.getByText(/21\.0%/)).toBeInTheDocument();
    });

    it("falls back to category name for legacy payloads missing dose_unit (edible -> mg)", () => {
      const legacyHome: HomeSummary = {
        category_breakdown: {
          edible: {
            count: 50,
            avg_price_cents: 2500,
            min_price_cents: 1500,
            max_price_cents: 4000,
            median_price_cents: 2400,
            avg_thc_pct: 11.7,
            brand_count: 8,
            in_stock_pct: 90,
            image_coverage_pct: 100,
            size_coverage_pct: 80,
            desc_coverage_pct: 100,
          },
        },
      };
      const legacyCohort: CohortSummary = {
        cohort_size: 10,
        category_avg: {
          edible: {
            avg_count: 100,
            avg_price_cents: 2300,
            avg_thc_pct: 32.3,
          },
        },
      };
      render(
        <CategoryBreakdownTable home={legacyHome} cohort={legacyCohort} />,
      );
      // Even on legacy data without dose_unit, the FE knows edible is mg.
      expect(screen.queryByText(/11\.7%/)).not.toBeInTheDocument();
      expect(screen.getAllByText(/n\/a \(mg\)/).length).toBeGreaterThanOrEqual(2);
    });
  });
});

describe("BrandShelfView", () => {
  const leaderboard: LeaderboardRow[] = [
    {
      id: "c1",
      name: "Comp 1",
      top_brands: [
        { brand: "Example Banner", count: 30 },
        { brand: "Sample Edibles", count: 20 },
      ],
    },
    {
      id: "c2",
      name: "Comp 2",
      top_brands: [
        { brand: "Example Banner", count: 25 },
        { brand: "Sample Edibles", count: 15 },
        { brand: "Sample Prerolls", count: 10 },
      ],
    },
  ];

  it("renders home top brands and cohort widely-carried brands", () => {
    render(<BrandShelfView home={home} leaderboard={leaderboard} />);
    expect(screen.getByText("Examplevape")).toBeInTheDocument();
    expect(screen.getAllByText(/Example Banner/).length).toBeGreaterThan(0);
  });

  it("shows a Gap badge for cohort brands the home doesn't carry", () => {
    render(<BrandShelfView home={home} leaderboard={leaderboard} />);
    // home carries Examplevape + Example Banner; cohort widely-carries Example Banner + Sample Edibles
    // (+ Sample Prerolls at threshold). Sample Edibles + Sample Prerolls are gaps.
    const gaps = screen.getAllByText("Gap");
    expect(gaps.length).toBeGreaterThanOrEqual(1);
  });
});
