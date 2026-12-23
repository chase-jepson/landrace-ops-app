import type { ReactElement } from "react";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { fetchReportServer } from "@/lib/compare/report-api";
import { PaidReportView } from "./PaidReportView";
import { emitEventServer } from "@/lib/telemetry-server";
import { createServerClient } from "@/lib/supabase-server";
import { requireFeature } from "@/lib/auth/require-feature";

interface PageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string; checkout?: string }>;
}

/**
 * /market-scan/report/[id], server-component report page.
 * Market Scan is free (2026-06-17): every completed run renders the full
 * PaidReportView. Branches on `run_status`:
 *   - 404 → notFound() (T-31-10 existence isolation)
 *   - 409 OR in-flight statuses → redirect to /market-scan/processing/[id]
 *   - failed/refunded → refund banner (historical paid runs only)
 *   - empty_menu → menu-not-detected panel
 *   - completed → PaidReportView
 */
export default async function ComparePageRoute({
  params,
  searchParams,
}: PageProps): Promise<ReactElement> {
  await requireFeature("market_scan_enabled");
  const { id } = await params;
  const sp = await searchParams;
  const h = await headers();
  const cookieHeader = h.get("cookie") ?? "";

  const result = await fetchReportServer(id, cookieHeader);

  if (!result.ok) {
    if (result.error.status === 404) {
      notFound();
    }
    if (result.error.status === 402 || result.error.status === 409) {
      redirect(`/market-scan/processing/${id}`);
    }
    return (
      <div
        className="mx-auto max-w-3xl px-6 py-10"
        data-testid="report-error-banner"
      >
        <p className="text-sm leading-6 text-destructive">
          We couldn&apos;t load this report. {result.error.message}
        </p>
      </div>
    );
  }

  const report = result.payload;

  if (
    report.run_status === "pending" ||
    report.run_status === "reading" ||
    report.run_status === "scoring"
  ) {
    redirect(`/market-scan/processing/${id}`);
  }

  if (report.run_status === "failed" || report.run_status === "refunded") {
    // Pull the real refunded amount off the payments row tied to this run so
    // a $5 rerun refund doesn't show "$10". RLS (`payments_owner_select`) is
    // already enforced server-side. If the lookup fails (no row, or RLS hides
    // it), fall back to the canonical first-paid label, which still beats a
    // hardcoded literal because it tracks /api/pricing.
    const refundLabel = await refundLabelForRun(id);
    return (
      <div
        className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10"
        data-testid="refund-banner"
      >
        <h1 className="text-xl leading-7 font-semibold text-text-primary">
          Your LandraceOps run was refunded
        </h1>
        <p className="text-sm leading-6 text-text-secondary">
          We couldn&apos;t read enough competitor menus for a reliable report, so
          Stripe has refunded {refundLabel} to your card. This usually clears
          in 5-10 business days.
        </p>
        <a
          href="/market-scan"
          className="text-sm text-mint underline hover:text-mint-muted"
        >
          Start a new run
        </a>
      </div>
    );
  }

  // Issue #285: the executor short-circuits when the home menu
  // has fewer than MIN_SKUS_FOR_REPORT (25) SKUs and writes a
  // sentinel payload with menu_status='empty_menu'. Render an
  // actionable "menu not detected" panel instead of the scored UI.
  if (report.menu_status === "empty_menu") {
    return (
      <div
        className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10"
        data-testid="empty-menu-banner"
      >
        <h1 className="text-xl leading-7 font-semibold text-text-primary">
          We couldn&apos;t read your menu
        </h1>
        <p className="text-sm leading-6 text-text-secondary">
          We found {report.home_product_count ?? 0} products in the menu file for{" "}
          <strong className="text-text-primary">{report.home_store.name}</strong>
. A scored report needs at least 25. Check these:
        </p>
        <ul className="ml-6 list-disc text-sm leading-6 text-text-secondary">
          <li>The store&apos;s menu_url points to the right CSV file.</li>
          <li>Every product row has a name, a category, and a price.</li>
        </ul>
        <a
          href="/market-scan"
          className="text-sm text-mint underline hover:text-mint-muted"
        >
          Start a new run
        </a>
      </div>
    );
  }

  // Market Scan is free: every completed run renders the full report.
  // 33-10b: report_viewed fires once per server render. Required field: run_id.
  await emitEventServer({
    event_type: "report_viewed",
    properties: { run_id: id },
  });
  return <PaidReportView report={report} activeTab={sp.tab ?? "summary"} />;
}

/**
 * Look up the dollar-formatted refund amount for a run. Refunds only exist for
 * historical paid runs (Market Scan is free as of 2026-06-17 - no new charges).
 * `payments.amount_cents` IS the refunded total (see
 * api/services/payments/handlers.py::handle_payment_refunded). The query is
 * scoped through the user's Supabase session, so RLS guarantees we can only
 * read the caller's own payment row. On any miss, fall back to a generic label.
 */
async function refundLabelForRun(runId: string): Promise<string> {
  try {
    const supabase = await createServerClient();
    const { data, error } = await supabase
      .from("payments")
      .select("amount_cents")
      .eq("run_id", runId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!error && data && typeof data.amount_cents === "number") {
      return `$${(data.amount_cents / 100).toFixed(0)}`;
    }
  } catch {
    // Fall through to the generic label below.
  }
  return "your payment";
}
