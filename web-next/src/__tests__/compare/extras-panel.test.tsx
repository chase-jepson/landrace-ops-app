import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { ExtrasPanel } from "@/components/compare/ExtrasPanel";
import type {
  ReportExtras,
  TierBandBasket,
  TierBandStats,
} from "@/lib/compare/report";

function buildExtras(overrides: Partial<ReportExtras> = {}): ReportExtras {
  return {
    thc_pricing_curve: { categories: [] },
    price_ladder_gaps: { rows: [] },
    format_coverage: { formats: [], summary: "", gap_count: 0 },
    inflated_thc_outliers: { count: 0, caps: {}, items: [] },
    ...overrides,
  };
}

describe("ExtrasPanel", () => {
  it("returns null when nothing to show", () => {
    const { container } = render(<ExtrasPanel extras={buildExtras()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the THC-pricing curve when categories present", () => {
    const extras = buildExtras({
      thc_pricing_curve: {
        categories: [
          {
            category: "flower",
            home_efficiency: 1.74,
            cohort_median: 1.45,
            premium_pct: 20.0,
            sample_size_home: 30,
            sample_size_cohort: 200,
            worst_offenders: [
              {
                name: "Test SKU",
                brand: "TestBrand",
                size: "3.5g",
                price_cents: 6500,
                thc_pct: 22.0,
                efficiency: 8.5,
              },
            ],
          },
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(screen.getByText(/Potency premium index/)).toBeInTheDocument();
    expect(screen.getByText(/\+20\.0%/)).toBeInTheDocument();
    expect(screen.getByText(/Test SKU/)).toBeInTheDocument();
  });

  it("renders price ladder gaps with the gap badge", () => {
    const extras = buildExtras({
      price_ladder_gaps: {
        rows: [
          {
            category: "flower",
            size_label: "3.5g",
            tiers: [
              {
                tier: "entry",
                price_range_cents: [0, 2500],
                home_skus: 0,
                cohort_skus: 12,
              },
              {
                tier: "mid",
                price_range_cents: [2500, 4500],
                home_skus: 5,
                cohort_skus: 20,
              },
              {
                tier: "premium",
                price_range_cents: [4500, null],
                home_skus: 8,
                cohort_skus: 18,
              },
            ],
            gaps: ["entry"],
            cohort_size: 50,
            home_size: 13,
          },
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(screen.getByText(/Price ladder coverage/)).toBeInTheDocument();
    expect(screen.getByText("3.5g")).toBeInTheDocument();
    // The gap label is rendered in the table.
    expect(screen.getAllByText("entry").length).toBeGreaterThan(0);
  });

  it("renders format coverage with gap counts", () => {
    const extras = buildExtras({
      format_coverage: {
        formats: [
          {
            format: "live resin",
            home_count: 0,
            cohort_avg_count: 8.4,
            cohort_carry_pct: 90,
            is_gap: true,
          },
          {
            format: "distillate",
            home_count: 12,
            cohort_avg_count: 10.0,
            cohort_carry_pct: 100,
            is_gap: false,
          },
        ],
        summary: "1 of 12 formats are gaps your cohort fills.",
        gap_count: 1,
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(screen.getByText(/Concentrate format mix/)).toBeInTheDocument();
    expect(screen.getByText("live resin")).toBeInTheDocument();
    expect(screen.getByText("distillate")).toBeInTheDocument();
    // "Gap" pill renders next to live resin
    expect(screen.getByText("Gap")).toBeInTheDocument();
  });

  it("renders anchor brands beneath each concentrate gap row (PR 5.1c, #171)", () => {
    const extras = buildExtras({
      format_coverage: {
        formats: [
          {
            format: "live rosin",
            home_count: 0,
            cohort_avg_count: 7.4,
            cohort_carry_pct: 80,
            is_gap: true,
            anchor_brands: ["710 LABS", "NASHA", "Garcia Hand Picked"],
          },
          {
            format: "distillate",
            home_count: 12,
            cohort_avg_count: 10.0,
            cohort_carry_pct: 100,
            is_gap: false,
            anchor_brands: ["Examplevape", "Sample Extracts"],
          },
        ],
        summary: "1 of 12 formats are gaps your cohort fills.",
        gap_count: 1,
      },
    });
    render(<ExtrasPanel extras={extras} />);
    // Anchor brands surface ONLY for gap rows, named on the card body.
    const anchorLine = screen.getByTestId("format-anchor-brands-live rosin");
    expect(anchorLine).toHaveTextContent("710 LABS");
    expect(anchorLine).toHaveTextContent("NASHA");
    expect(anchorLine).toHaveTextContent("Garcia Hand Picked");
    // Non-gap rows do NOT show an anchor footnote (no operator action).
    expect(
      screen.queryByTestId("format-anchor-brands-distillate"),
    ).not.toBeInTheDocument();
    // Footer guidance points the operator at the anchor list rather than
    // the legacy 'talk to your distributor' nudge.
    expect(
      screen.getByText(/use the anchor brands as a starting brand list/i),
    ).toBeInTheDocument();
  });

  it("renders inflated THC warnings", () => {
    const extras = buildExtras({
      inflated_thc_outliers: {
        count: 1,
        caps: { flower: 32.0 },
        items: [
          {
            name: "Frosted Flower",
            brand: "TestBrand",
            category: "flower",
            format: "flower",
            thc_pct: 42.5,
            cap: 32.0,
            size: "3.5g",
          },
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(
      screen.getByText(/Out-of-bound THC declarations/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Frosted Flower/)).toBeInTheDocument();
    expect(screen.getByText(/42\.5%/)).toBeInTheDocument();
  });

  // ---------------------------------------------------------------------
  // PR 2.4: Quality Band Coverage panel - not_carried, soft framing,
  // and the cross-state cohort caveat (#175, #223, #237).
  // ---------------------------------------------------------------------

  function band(home: number, cohort: number, centroid: number): TierBandStats {
    return {
      min_cents: 0,
      max_cents: null,
      centroid_cents: centroid,
      home_skus: home,
      cohort_skus: cohort,
    };
  }

  function basket(
    overrides: Partial<TierBandBasket> & Pick<TierBandBasket, "verdict">,
  ): TierBandBasket {
    return {
      category: "flower",
      size_label: "3.5g",
      bands: {
        value: band(0, 30, 2500),
        mid: band(0, 40, 4000),
        top: band(0, 30, 6000),
      },
      missing_bands: ["value", "mid", "top"],
      indistinguishable_clusters: [],
      cohort_size: 100,
      home_size: 0,
      ...overrides,
    };
  }

  it("renders not_carried baskets distinctly from missing_mid", () => {
    const extras = buildExtras({
      tier_band_coverage: {
        baskets: [
          basket({
            verdict: "missing_mid",
            size_label: "3.5g",
            bands: {
              value: band(3, 30, 2500),
              mid: band(0, 40, 4000),
              top: band(2, 30, 6000),
            },
            missing_bands: ["mid"],
            home_size: 5,
          }),
          basket({
            verdict: "not_carried",
            size_label: "7g",
            // All zeros - the size class is skipped entirely.
          }),
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    // not_carried gets context copy, NOT the legacy "MISSING MID BAND" yelling.
    expect(screen.getByText(/Size class not carried/i)).toBeInTheDocument();
    expect(screen.getByText(/no SKUs in this size class/i)).toBeInTheDocument();
    // missing_mid uses softened framing - no "MISSING MID BAND" copy anywhere.
    expect(screen.queryByText(/MISSING MID BAND/)).not.toBeInTheDocument();
    expect(screen.getByText(/No mid-tier SKUs/i)).toBeInTheDocument();
  });

  it("does not paint missing-band cells red on a not_carried basket", () => {
    const extras = buildExtras({
      tier_band_coverage: {
        baskets: [
          basket({
            verdict: "not_carried",
            size_label: "14g",
          }),
        ],
      },
    });
    const { container } = render(<ExtrasPanel extras={extras} />);
    // The warn paint uses the .border-warn class. A not_carried basket has
    // every band at zero, so over-flagging would yell on every cell - we
    // suppress that per #237.
    expect(container.querySelectorAll(".border-warn").length).toBe(0);
  });

  it("renders the cross-state cohort caveat when isMixed", () => {
    const extras = buildExtras({
      tier_band_coverage: {
        baskets: [
          basket({
            verdict: "missing_mid",
            bands: {
              value: band(3, 30, 2500),
              mid: band(0, 40, 4000),
              top: band(2, 30, 6000),
            },
            missing_bands: ["mid"],
            home_size: 5,
          }),
        ],
      },
    });
    render(<ExtrasPanel extras={extras} cohortIsMultiState />);
    expect(
      screen.getByTestId("tier-band-multi-state-caveat"),
    ).toBeInTheDocument();
    expect(screen.getByText(/multi-state cohort/i)).toBeInTheDocument();
  });

  it("omits the cross-state caveat for single-state cohorts", () => {
    const extras = buildExtras({
      tier_band_coverage: {
        baskets: [
          basket({
            verdict: "missing_mid",
            bands: {
              value: band(3, 30, 2500),
              mid: band(0, 40, 4000),
              top: band(2, 30, 6000),
            },
            missing_bands: ["mid"],
            home_size: 5,
          }),
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(
      screen.queryByTestId("tier-band-multi-state-caveat"),
    ).not.toBeInTheDocument();
  });

  it("uses softened buyer-side framing in the panel header", () => {
    const extras = buildExtras({
      tier_band_coverage: {
        baskets: [
          basket({
            verdict: "missing_mid",
            bands: {
              value: band(3, 30, 2500),
              mid: band(0, 40, 4000),
              top: band(2, 30, 6000),
            },
            missing_bands: ["mid"],
            home_size: 5,
          }),
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    // New copy treats missing-mid as buyer-side guidance, not a defect.
    expect(
      screen.getByText(/intentionally value-positioned/i),
    ).toBeInTheDocument();
  });

  // ---------------------------------------------------------------------
  // PR 2.5 (#244): brand-depth verdict copy. The "Focused" verdict in
  // this panel must not contradict the merchandising dimension's "you
  // need 50+ brands" message - assortment is a curve, not a one-way push.
  // ---------------------------------------------------------------------

  it("softens the Focused verdict for narrow brand counts so it does not contradict the merchandising dimension", () => {
    const extras = buildExtras({
      brand_depth: {
        brand_count: 22,
        median_skus_per_brand: 6,
        singleton_pct: 18,
        cohort_median_skus_per_brand: 3.0,
        cohort_singleton_pct: 40,
      },
    });
    render(<ExtrasPanel extras={extras} />);
    // The narrow-and-deep posture is acknowledged...
    expect(
      screen.getByText(/Focused - narrow and deep/i),
    ).toBeInTheDocument();
    // ...but flagged as a curve trade-off so the operator does not see
    // this verdict as contradicting the merchandising score.
    expect(
      screen.getByText(/curve trade-off, not a defect/i),
    ).toBeInTheDocument();
  });

  it("uses the original Focused copy for wide-and-deep menus that already clear merchandising thresholds", () => {
    const extras = buildExtras({
      brand_depth: {
        brand_count: 60,
        median_skus_per_brand: 7,
        singleton_pct: 12,
        cohort_median_skus_per_brand: 4.0,
        cohort_singleton_pct: 30,
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(
      screen.getByText(/Focused - narrow and deep, a good target for most stores\./i),
    ).toBeInTheDocument();
  });

  it("splits flagged THC items by format and excludes legitimate infused PRs", () => {
    // Per PR 2.1: legitimate infused PRs (35-55%+) are not in `items`,
    // and the panel breakdown labels each format for the operator.
    const extras = buildExtras({
      inflated_thc_outliers: {
        count: 2,
        caps: {
          flower: 32.0,
          preroll_vanilla: 32.0,
          preroll_infused: 60.0,
        },
        items: [
          {
            name: "Vanilla PR",
            brand: "B",
            category: "pre-roll",
            format: "preroll_vanilla",
            thc_pct: 38.0,
            cap: 32.0,
            size: "1g",
          },
          {
            name: "Mega Infused PR",
            brand: "B",
            category: "pre-roll",
            format: "preroll_infused",
            thc_pct: 65.0,
            cap: 60.0,
            size: "1g",
          },
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    // Breakdown enumerates each format at least once.
    expect(
      screen.getByText(/1 Pre-roll \(vanilla\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/1 Pre-roll \(infused\)/),
    ).toBeInTheDocument();
    // Operator-facing reframe acknowledges legitimate infused PRs are excluded.
    expect(
      screen.getByText(/are not in[\s\S]*this list/i),
    ).toBeInTheDocument();
  });

  it("frames re-tier candidates as an audit list with sell-through caveat (#243)", () => {
    const extras = buildExtras({
      thc_pricing_curve: {
        categories: [
          {
            category: "flower",
            home_efficiency: 1.74,
            cohort_median: 1.45,
            premium_pct: 20.0,
            sample_size_home: 30,
            sample_size_cohort: 200,
            worst_offenders: [
              {
                name: "Example Flower",
                brand: "SAMPLECO",
                size: "1g",
                price_cents: 5000,
                thc_pct: 25,
                efficiency: 2,
              },
            ],
          },
        ],
      },
    });
    render(<ExtrasPanel extras={extras} />);
    expect(
      screen.getByText(/Potency-premium audit candidates/i),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("retier-sell-through-caveat-flower"),
    ).toHaveTextContent(/sell-through context/i);
    expect(
      screen.getByTestId("retier-sell-through-caveat-flower"),
    ).toHaveTextContent(/leave it alone/i);
  });
});
