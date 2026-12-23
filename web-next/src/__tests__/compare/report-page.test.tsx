import { describe, expect, it, vi, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import type { ReportPayload, DimensionKey } from "@/lib/compare/report";

// ---- Mocks (must be declared before importing the page) -------------------

const notFoundMock = vi.fn(() => {
  throw new Error("NEXT_NOT_FOUND");
});
const redirectMock = vi.fn((_url: string) => {
  throw new Error("NEXT_REDIRECT");
});

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => (name === "cookie" ? "session=abc" : null),
  }),
}));

vi.mock("next/navigation", () => ({
  notFound: () => notFoundMock(),
  redirect: (url: string) => redirectMock(url),
  usePathname: () => "/market-scan/report/run-42",
  useSearchParams: () => new URLSearchParams(""),
}));

vi.mock("next/link", () => ({
  __esModule: true,
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const fetchReportServerMock = vi.fn();
vi.mock("@/lib/compare/report-api", () => ({
  fetchReportServer: (runId: string, cookieHeader: string) =>
    fetchReportServerMock(runId, cookieHeader),
  requestCheckoutSession: vi.fn(),
}));

vi.mock("@/lib/feature-flags", () => ({
  isFeatureEnabled: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/telemetry-server", () => ({
  emitEventServer: vi.fn().mockResolvedValue(undefined),
}));

import ComparePageRoute from "@/app/market-scan/report/[id]/page";

function makeDim(
  key: DimensionKey,
  home_score: number,
): ReportPayload["dimensions"][number] {
  return {
    key,
    label: key.replace(/_/g, " "),
    home_score,
    cohort_median: 60,
    top_performer: { name: "Top Co", score: 90 },
    weight: 0.125,
    evidence: {},
  };
}

function makeReport(
  overrides: Partial<ReportPayload> = {},
): ReportPayload {
  const dimKeys: DimensionKey[] = [
    "metadata_completeness",
    "content_quality",
    "pricing_competitiveness",
    "polish_hygiene",
    "catalog_breadth",
    "freshness_activity",
    "merchandising",
    "compliance_signals",
  ];
  const dim_scores = Object.fromEntries(
    dimKeys.map((k) => [k, 70]),
  ) as Record<DimensionKey, number>;

  return {
    run_id: "run-42",
    run_status: "completed",
    tier: "paid",
    rubric_version: "2026.4",
    created_at: new Date().toISOString(),
    completed_at: new Date().toISOString(),
    home_store: {
      id: "home-1",
      name: "Home Dispensary",
      city: "Los Angeles",
      state: "CA",
    },
    overall_score: 71,
    cohort_median: 65,
    rank: 3,
    cohort_size: 21,
    leaderboard: [
      {
        dispensary_id: "home-1",
        name: "Home Dispensary",
        city: "Los Angeles",
        state: "CA",
        rank: 3,
        overall_score: 71,
        dim_scores,
        is_home: true,
      },
      {
        dispensary_id: "c1",
        name: "Alpha Co",
        city: "LA",
        state: "CA",
        rank: 1,
        overall_score: 92,
        dim_scores,
        is_home: false,
      },
    ],
    dimensions: dimKeys.map((k, i) => makeDim(k, 70 + i)),
    improvements: [
      {
        id: "imp-1",
        headline: "Add descriptions to 40 SKUs",
        dimension: "content_quality",
        uplift_points: 4.2,
        overall_impact: 1.8,
        effort_label: "~2 hours of work",
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  notFoundMock.mockClear();
  redirectMock.mockClear();
  fetchReportServerMock.mockReset();
});

describe("/market-scan/report/[id] page", () => {
  it("calls notFound() on a 404 from the API (cross-tenant + missing run)", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: false,
      error: { code: "not_found", message: "Not found", status: 404 },
    });
    await expect(
      ComparePageRoute({
        params: Promise.resolve({ id: "run-42" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(1);
  });

  it("redirects to /market-scan/processing/[id] on 409", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: false,
      error: { code: "run_in_progress", message: "Still running", status: 409 },
    });
    await expect(
      ComparePageRoute({
        params: Promise.resolve({ id: "run-42" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith(
      "/market-scan/processing/run-42",
    );
  });

  it("redirects to /market-scan/processing/[id] on 402", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: false,
      error: { code: "payment_required", message: "Pay up", status: 402 },
    });
    await expect(
      ComparePageRoute({
        params: Promise.resolve({ id: "run-42" }),
        searchParams: Promise.resolve({}),
      }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(redirectMock).toHaveBeenCalledWith(
      "/market-scan/processing/run-42",
    );
  });

  it("free + completed → renders the full PaidReportView (Market Scan is free)", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "free",
        run_status: "completed",
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { getByTestId } = render(element);
    // No tier gate: a free run renders the same full report as a paid one.
    expect(getByTestId("paid-report-view")).toBeInTheDocument();
  });

  it("paid + completed with no ?tab → renders Summary by default (no dim section grid in screen view)", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({ tier: "paid", run_status: "completed" }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { getByTestId, container } = render(element);
    expect(getByTestId("paid-report-view")).toBeInTheDocument();
    // PR 3.2 (closes #152): the legacy "Score breakdown" tab is gone, so
    // the Summary default no longer has a breakdown grid. The 8 dim
    // sections each live on their own tab now (dim-breadth ... dim-polish).
    expect(container.querySelector('[data-testid="breakdown-grid"]')).toBeNull();
    // The screen-visible per-dim section list only renders when the
    // active tab matches one of the dim-* ids. On Summary it must be
    // empty in the screen view (the print container still stacks them
    // for PDF readers; PR 3.3 restructures the print path).
    const screenView = container.querySelector('[data-testid="paid-report-view"]');
    const screenSections = screenView?.querySelectorAll(
      '.print\\:hidden [data-testid="dimension-section"]',
    );
    expect(screenSections?.length ?? 0).toBe(0);
  });

  // PR 3.2 (closes #152): each per-dim tab renders exactly one
  // DimensionSection (its own dim) plus the CohortStrengths context
  // panel above it. Spot-check with dim-pricing so a regression that
  // re-stacks all 8 sections under one tab fails loudly.
  it("paid + ?tab=dim-pricing → renders only the pricing DimensionSection", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({ tier: "paid", run_status: "completed" }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({ tab: "dim-pricing" }),
    });
    const { container } = render(element);
    const screenSections = container.querySelectorAll(
      '.print\\:hidden [data-testid="dimension-section"]',
    );
    expect(screenSections.length).toBe(1);
    expect(screenSections[0].getAttribute("data-dimension-key")).toBe(
      "pricing_competitiveness",
    );
  });

  it("paid + ?tab=improvements → renders ImprovementCards", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({ tier: "paid", run_status: "completed" }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({ tab: "improvements" }),
    });
    const { getByTestId, container } = render(element);
    expect(getByTestId("improvements-list")).toBeInTheDocument();
    const cards = container.querySelectorAll(
      '[data-testid="improvement-card"]',
    );
    expect(cards.length).toBeGreaterThanOrEqual(1);
  });

  it("run_status=failed → renders refund banner", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({ run_status: "failed", tier: "paid" }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { getByTestId, getByText } = render(element);
    expect(getByTestId("refund-banner")).toBeInTheDocument();
    expect(
      getByText(/Your LandraceOps run was refunded/),
    ).toBeInTheDocument();
  });

  // Issue #55: the Re-run CTA was removed from the report footer. The
  // re-run flow now lives on the user's profile/reports table where
  // each row already has run metadata. The 30-day visual-upgrade
  // behavior follows the CTA to that table; D-27's coverage moves with
  // it. Test intentionally removed here to keep the report-page suite
  // focused on the report itself.

  // PR 1.2 - projection drift fixture. Closes #220, #233.
  // overall_score 38.7 with 13.78 pts of lift.
  // Without the shared helper, ActionPlan computed 52 while PrintExecutiveSummary computed
  // 53. Now both must read 39 -> 53 with +13.8 lift.
  it("paid + ?tab=improvements + drift fixture -> projection panels agree (39, 53, +13.8)", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        overall_score: 38.7,
        // Per-card impacts that display as "+13.8" via toFixed(1) but
        // whose raw IEEE 754 sum is 13.78 - it made
        // the two panels disagree (53 and 52).
        improvements: [
          { id: "drift-1", title: "Disclose THC% (1)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-2", title: "Disclose THC% (2)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-3", title: "Disclose THC% (3)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-4", title: "Disclose THC% (4)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-5", title: "Disclose THC% (5)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-6", title: "Disclose THC% (6)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-7", title: "Disclose THC% (7)", action: "a", severity: "high", estimated_impact: 1.72, dimension: "compliance_signals" },
          { id: "drift-8", title: "Disclose THC% (8)", action: "a", severity: "high", estimated_impact: 1.74, dimension: "compliance_signals" },
        ],
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({ tab: "improvements" }),
    });
    const { getAllByTestId, container } = render(element);

    // Action plan score-projection card - appears twice (once in the
    // screen view under the improvements tab, once inside the
    // print:flex container). Both copies must read 39 -> 53 with
    // identical lift copy. Closes #220, #233.
    const projections = getAllByTestId("score-projection");
    expect(projections.length).toBeGreaterThanOrEqual(1);
    for (const projection of projections) {
      const text = projection.textContent ?? "";
      expect(text).toContain("39");
      expect(text).toContain("53");
      expect(text).toMatch(/\+13\.8/);
      // Negative assertions - the previous drift values must not appear.
      expect(text).not.toContain("62");
      expect(text).not.toContain("46");
      expect(text).not.toMatch(/\+15\.7/);
    }

    // Print executive summary (PDF view, hidden in screen but present
    // in DOM under the print:flex container) - must agree with the
    // action plan card.
    const execSummary = container.querySelector(
      '[data-testid="print-executive-summary"]',
    );
    expect(execSummary).not.toBeNull();
    const execText = execSummary?.textContent ?? "";
    expect(execText).toContain("53");
    expect(execText).toMatch(/\+13\.8/);
    // Negative assertion: the previous drift values must not appear.
    expect(execText).not.toMatch(/\+15\.7/);
    expect(execText).not.toMatch(/\b62\b/);
  });

  // PR 4.1 (#156, #209): market-maturity callout. Cover renders the
  // one-line context when tier is set; suppresses cleanly on unknown
  // states so we never put a bogus classification on the cover.
  it("paid + market_context.tier=emerging -> cover renders market-context callout", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        home_store: {
          id: "home-1",
          name: "Home Dispensary",
          city: "Newark",
          state: "NJ",
        },
        market_context: {
          state: "NJ",
          tier: "emerging",
          tier_label: "Emerging",
          summary:
            "Limited-license recreational market with demand exceeding supply.",
          pricing_note:
            "Retail prices run 50-100% above mature markets. Margins are wide today and will compress in 18-24 months as supply expands.",
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    const callouts = container.querySelectorAll(
      '[data-testid="market-context"]',
    );
    expect(callouts.length).toBeGreaterThanOrEqual(1);
    const text = callouts[0].textContent ?? "";
    expect(text).toContain("NJ");
    expect(text).toContain("Emerging");
    expect(text).toContain("50-100%");
  });

  it("paid + market_context.tier=unknown -> cover suppresses market-context callout", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        home_store: {
          id: "home-1",
          name: "Home Dispensary",
          city: "Austin",
          state: "TX",
        },
        market_context: {
          state: "TX",
          tier: "unknown",
          tier_label: "Unknown",
          summary: "Market context not classified.",
          pricing_note: "",
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    const callouts = container.querySelectorAll(
      '[data-testid="market-context"]',
    );
    expect(callouts.length).toBe(0);
  });

  it("paid + market_context absent -> cover suppresses market-context callout (legacy run)", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    const callouts = container.querySelectorAll(
      '[data-testid="market-context"]',
    );
    expect(callouts.length).toBe(0);
  });

  // #256: maturity badge - inline pill near the H1. Suppressed on
  // unknown-tier and legacy runs the same way the descriptive callout is.
  it("paid + market_context.tier=emerging -> maturity badge renders near H1", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        home_store: {
          id: "home-1",
          name: "Home Dispensary",
          city: "Newark",
          state: "NJ",
        },
        market_context: {
          state: "NJ",
          tier: "emerging",
          tier_label: "Emerging",
          summary: "Limited-license recreational market.",
          pricing_note: "Retail prices run 50-100% above mature markets.",
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    const badges = container.querySelectorAll('[data-testid="maturity-badge"]');
    expect(badges.length).toBeGreaterThanOrEqual(1);
    expect(badges[0].textContent).toContain("Emerging");
  });

  it("paid + market_context.tier=unknown -> maturity badge suppressed", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        market_context: {
          state: "TX",
          tier: "unknown",
          tier_label: "Unknown",
          summary: "Market context not classified.",
          pricing_note: "",
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    expect(container.querySelectorAll('[data-testid="maturity-badge"]').length)
      .toBe(0);
  });

  // #262: stage-aware caveat fires for bottom-of-cohort or sub-scale stores.
  it("rank in bottom third -> stage-aware caveat renders", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        rank: 9,
        cohort_size: 10,
        home_summary: {
          product_count: 800,
          median_price_cents: 4000,
          avg_price_cents: 4200,
          avg_thc_pct: 22,
          last_menu_update_at: null,
          hours_since_update: 2,
          has_live_menu: true,
        },
        cohort_summary: {
          cohort_size: 10,
          median_product_count: 900,
          avg_product_count: 950,
          median_price_cents: 4500,
          avg_price_cents: 4500,
          unique_brand_count: 80,
          avg_brands_per_store: 30,
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    const caveats = container.querySelectorAll('[data-testid="stage-aware-caveat"]');
    expect(caveats.length).toBeGreaterThanOrEqual(1);
    expect(caveats[0].textContent).toMatch(/Stage-aware framing/);
  });

  it("sub-scale catalog (home < 75% of cohort median) -> stage-aware caveat renders", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        rank: 3,  // mid-cohort rank, so rank trigger does NOT fire
        cohort_size: 10,
        home_summary: {
          product_count: 400,  // 40% of cohort median - fires product trigger
          median_price_cents: 4000,
          avg_price_cents: 4200,
          avg_thc_pct: 22,
          last_menu_update_at: null,
          hours_since_update: 2,
          has_live_menu: true,
        },
        cohort_summary: {
          cohort_size: 10,
          median_product_count: 1000,
          avg_product_count: 950,
          median_price_cents: 4500,
          avg_price_cents: 4500,
          unique_brand_count: 80,
          avg_brands_per_store: 30,
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    expect(
      container.querySelectorAll('[data-testid="stage-aware-caveat"]').length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("rank #3 + at-scale catalog -> stage-aware caveat suppressed", async () => {
    fetchReportServerMock.mockResolvedValue({
      ok: true,
      payload: makeReport({
        tier: "paid",
        run_status: "completed",
        rank: 3,
        cohort_size: 10,
        home_summary: {
          product_count: 950,
          median_price_cents: 4000,
          avg_price_cents: 4200,
          avg_thc_pct: 22,
          last_menu_update_at: null,
          hours_since_update: 2,
          has_live_menu: true,
        },
        cohort_summary: {
          cohort_size: 10,
          median_product_count: 1000,
          avg_product_count: 950,
          median_price_cents: 4500,
          avg_price_cents: 4500,
          unique_brand_count: 80,
          avg_brands_per_store: 30,
        },
      }),
    });
    const element = await ComparePageRoute({
      params: Promise.resolve({ id: "run-42" }),
      searchParams: Promise.resolve({}),
    });
    const { container } = render(element);
    expect(
      container.querySelectorAll('[data-testid="stage-aware-caveat"]').length,
    ).toBe(0);
  });
});
