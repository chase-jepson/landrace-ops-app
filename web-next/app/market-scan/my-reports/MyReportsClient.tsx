"use client";

import { useState, type ReactElement } from "react";
import { CompareWizardModal } from "@/components/compare/CompareWizardModal";
import { MyReportsTable, type MyReportsRow } from "@/components/compare/MyReportsTable";
import { MyReportsPager } from "./MyReportsPager";
import { MyReportsFilters, type FilterOption } from "./MyReportsFilters";

interface MyReportsClientProps {
  rows: MyReportsRow[];
  /** Filtered total used for the pager denominator. */
  total: number;
  /** Total runs across all pages, regardless of filters — drives the
   *  empty-state CTA when the user has never run a Market Scan. */
  unfilteredTotal: number;
  /** 1-indexed current page from the server. */
  currentPage: number;
  /** Items per page (matches the server's slice). */
  pageSize: number;
  filters: {
    q: string;
    store: string;
    city: string;
    state: string;
    status: string;
  };
  filterOptions: {
    stores: FilterOption[];
    cities: FilterOption[];
    states: FilterOption[];
    statuses: FilterOption[];
  };
}

/**
 * Client wrapper for /market-scan/my-reports. Owns the wizard-modal open
 * state so the empty-state CTA can launch the wizard in place rather
 * than navigating to /market-scan and forcing a second click.
 *
 * The empty-state copy renders when the user has zero runs total
 * (unfilteredTotal === 0). When the user has runs but the current
 * filters match nothing, the table renders its own "No reports match
 * these filters" row instead so the filter bar stays visible.
 */
export function MyReportsClient({
  rows,
  total,
  unfilteredTotal,
  currentPage,
  pageSize,
  filters,
  filterOptions,
}: MyReportsClientProps): ReactElement {
  const [wizardOpen, setWizardOpen] = useState(false);
  const isEmpty = unfilteredTotal === 0;

  if (isEmpty) {
    return (
      <>
        <section
          className="space-y-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6"
          data-testid="my-reports-empty-cta"
        >
          <p className="text-sm leading-6 text-text-primary">
            It looks like you haven&apos;t run a Market Scan before.{" "}
            <button
              type="button"
              onClick={() => setWizardOpen(true)}
              className="font-medium text-mint underline-offset-2 hover:underline"
              data-testid="empty-state-start-cta"
            >
              Click here to get started.
            </button>
          </p>
          <p className="text-sm leading-6 text-text-secondary">
            A Market Scan report compares your published menu against the 10
            nearest dispensaries on eight quality dimensions - assortment,
            pricing, brand mix, content, polish, menu sync, merchandising, and
            disclosure hygiene. You get a cohort rank, a list of where you win and
            where you trail, and a prioritized set of action items you can take
            on Monday morning.
          </p>
        </section>
        <CompareWizardModal open={wizardOpen} onOpenChange={setWizardOpen} />
      </>
    );
  }

  return (
    <>
      <MyReportsFilters
        stores={filterOptions.stores}
        cities={filterOptions.cities}
        states={filterOptions.states}
        statuses={filterOptions.statuses}
        current={filters}
      />
      <MyReportsTable rows={rows} />
      {total === 0 ? (
        <p className="text-xs text-text-muted">No reports match these filters.</p>
      ) : null}
      {total > pageSize ? (
        <MyReportsPager
          current={currentPage}
          total={total}
          pageSize={pageSize}
          filterParams={filters}
        />
      ) : null}
      <CompareWizardModal open={wizardOpen} onOpenChange={setWizardOpen} />
    </>
  );
}
