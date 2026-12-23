import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { BrandConcentrationView } from "@/components/compare/BrandConcentrationView";
import { PricingExposure } from "@/components/compare/PricingExposure";
import { RetentionFramingCallout } from "@/components/compare/RetentionFramingCallout";
import type {
  BrandConcentrationRow,
  HomeSummary,
} from "@/lib/compare/report";

describe("PricingExposure (PR 5.3 #208)", () => {
  it("uses the 'Price gap concentration' headline", () => {
    const home: HomeSummary = {
      product_count: 1300,
      category_breakdown: {
        flower: {
          count: 500,
          avg_price_cents: 5000,
          min_price_cents: 2000,
          max_price_cents: 7000,
          median_price_cents: 5000,
          avg_thc_pct: 25,
          brand_count: 30,
          in_stock_pct: 100,
          image_coverage_pct: 100,
          size_coverage_pct: 100,
          desc_coverage_pct: 100,
        },
        tincture: {
          count: 5,
          avg_price_cents: 4000,
          min_price_cents: 2000,
          max_price_cents: 5000,
          median_price_cents: 4000,
          avg_thc_pct: null,
          brand_count: 3,
          in_stock_pct: 100,
          image_coverage_pct: 100,
          size_coverage_pct: 100,
          desc_coverage_pct: 100,
        },
        beverage: {
          count: 2,
          avg_price_cents: 1500,
          min_price_cents: 1200,
          max_price_cents: 1800,
          median_price_cents: 1500,
          avg_thc_pct: null,
          brand_count: 2,
          in_stock_pct: 100,
          image_coverage_pct: 100,
          size_coverage_pct: 100,
          desc_coverage_pct: 100,
        },
      },
      price_index: {
        tincture: {
          home_avg_cents: 4000,
          cohort_avg_cents: 3000,
          index: 133,
          position: "over",
        },
        beverage: {
          home_avg_cents: 1500,
          cohort_avg_cents: 1200,
          index: 125,
          position: "over",
        },
      },
    };
    render(<PricingExposure home={home} />);
    expect(
      screen.getByText("Price gap concentration"),
    ).toBeInTheDocument();
    // The legacy "every line" copy is gone.
    expect(
      screen.queryByText(/every line/i),
    ).not.toBeInTheDocument();
  });

  it("renders the per-category share-of-menu footnote", () => {
    const home: HomeSummary = {
      product_count: 1000,
      category_breakdown: {
        tincture: {
          count: 5,
          avg_price_cents: 4000,
          min_price_cents: 0,
          max_price_cents: 0,
          median_price_cents: 0,
          avg_thc_pct: null,
          brand_count: 0,
          in_stock_pct: 0,
          image_coverage_pct: 0,
          size_coverage_pct: 0,
          desc_coverage_pct: 0,
        },
      },
      price_index: {
        tincture: {
          home_avg_cents: 4000,
          cohort_avg_cents: 3000,
          index: 133,
          position: "over",
        },
      },
    };
    render(<PricingExposure home={home} />);
    // 5 of 1000 SKUs = 0.5%
    const footnote = screen.getByTestId(
      "pricing-exposure-share-tincture",
    );
    expect(footnote).toHaveTextContent(/5 SKUs/);
    expect(footnote).toHaveTextContent(/0\.5% of menu/);
  });

  it("surfaces aggregate menu-share scope in the closing line", () => {
    const home: HomeSummary = {
      product_count: 1000,
      category_breakdown: {
        tincture: {
          count: 5,
          avg_price_cents: 4000,
          min_price_cents: 0,
          max_price_cents: 0,
          median_price_cents: 0,
          avg_thc_pct: null,
          brand_count: 0,
          in_stock_pct: 0,
          image_coverage_pct: 0,
          size_coverage_pct: 0,
          desc_coverage_pct: 0,
        },
        beverage: {
          count: 2,
          avg_price_cents: 1500,
          min_price_cents: 0,
          max_price_cents: 0,
          median_price_cents: 0,
          avg_thc_pct: null,
          brand_count: 0,
          in_stock_pct: 0,
          image_coverage_pct: 0,
          size_coverage_pct: 0,
          desc_coverage_pct: 0,
        },
      },
      price_index: {
        tincture: {
          home_avg_cents: 4000,
          cohort_avg_cents: 3000,
          index: 133,
          position: "over",
        },
        beverage: {
          home_avg_cents: 1500,
          cohort_avg_cents: 1200,
          index: 125,
          position: "over",
        },
      },
    };
    render(<PricingExposure home={home} />);
    const scope = screen.getByTestId("pricing-exposure-scope");
    // 7 of 1000 = 0.7%
    expect(scope).toHaveTextContent(/7/);
    expect(scope).toHaveTextContent(/1,000/);
    expect(scope).toHaveTextContent(/0\.7% of menu/);
  });
});

describe("BrandConcentrationView (PR 5.3 #218)", () => {
  it("renders empty-state copy when no rows cross the 25% floor", () => {
    render(<BrandConcentrationView rows={[]} />);
    expect(
      screen.getByTestId("brand-concentration-empty"),
    ).toHaveTextContent(/No single-brand concentration above 25%/);
  });

  it("renders one row per (category, brand) concentration", () => {
    const rows: BrandConcentrationRow[] = [
      {
        category: "vape",
        brand: "VapeKing",
        sku_count: 60,
        category_sku_count: 100,
        share_pct: 60.0,
        risk_band: "critical",
      },
      {
        category: "flower",
        brand: "FlowerKing",
        sku_count: 30,
        category_sku_count: 100,
        share_pct: 30.0,
        risk_band: "watch",
      },
    ];
    render(<BrandConcentrationView rows={rows} />);
    expect(screen.getByText("VapeKing")).toBeInTheDocument();
    expect(screen.getByText("FlowerKing")).toBeInTheDocument();
    expect(screen.getByText("Vape")).toBeInTheDocument();
    expect(screen.getByText("Flower")).toBeInTheDocument();
    expect(screen.getByText("Critical")).toBeInTheDocument();
    expect(screen.getByText("Watch")).toBeInTheDocument();
    expect(screen.getByText("60.0%")).toBeInTheDocument();
    expect(screen.getByText("30.0%")).toBeInTheDocument();
  });

  it("states the 25-35% / 35-50% / 50%+ thresholds in the intro", () => {
    render(<BrandConcentrationView rows={[]} />);
    expect(screen.getByText(/25-35%/)).toBeInTheDocument();
    expect(screen.getByText(/35-50%/)).toBeInTheDocument();
    expect(screen.getByText(/50%\+/)).toBeInTheDocument();
  });
});

describe("RetentionFramingCallout (PR 5.3 #227)", () => {
  it("renders nothing when action count is below 3", () => {
    const { container } = render(
      <RetentionFramingCallout actionCount={2} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders the retention/LTV framing when action count is 3 or more", () => {
    render(<RetentionFramingCallout actionCount={3} />);
    expect(
      screen.getByTestId("retention-framing-callout"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/repeat-shopper behavior/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/15-20% LTV over 24 months/),
    ).toBeInTheDocument();
  });

  it("supports a print variant", () => {
    render(<RetentionFramingCallout actionCount={5} forPrint />);
    expect(
      screen.getByTestId("retention-framing-callout"),
    ).toBeInTheDocument();
  });
});
