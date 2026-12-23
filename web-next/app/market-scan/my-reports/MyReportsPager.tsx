"use client";

import type { ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Pager } from "@/components/ui/pager";

interface MyReportsPagerProps {
  current: number;
  total: number;
  pageSize: number;
  /**
   * Filter params from the server. The pager preserves these on every
   * page-change href so users don't lose their filter context when
   * stepping through pages.
   */
  filterParams: {
    q?: string;
    store?: string;
    city?: string;
    state?: string;
    status?: string;
  };
}

/**
 * Pager wrapper for /market-scan/my-reports. URL-driven via `?page=N`,
 * mirroring the catalog pager (CatalogPager.tsx) so navigation, deep-links,
 * and back-button behavior stay consistent across surfaces. Filter params
 * are merged into every page href so the user keeps their filter context
 * when paging.
 */
export function MyReportsPager({
  current,
  total,
  pageSize,
  filterParams,
}: MyReportsPagerProps): ReactElement | null {
  const router = useRouter();

  const buildQs = (page: number): string => {
    const params = new URLSearchParams();
    if (page > 1) params.set("page", String(page));
    if (filterParams.q) params.set("q", filterParams.q);
    if (filterParams.store) params.set("store", filterParams.store);
    if (filterParams.city) params.set("city", filterParams.city);
    if (filterParams.state) params.set("state", filterParams.state);
    if (filterParams.status) params.set("status", filterParams.status);
    return params.toString();
  };

  const hrefFor = (page: number): string => {
    const qs = buildQs(page);
    return qs ? `/market-scan/my-reports?${qs}` : "/market-scan/my-reports";
  };

  const onChange = (page: number): void => {
    router.push(hrefFor(page));
  };

  return (
    <div className="flex justify-start">
      <Pager
        current={current}
        total={total}
        pageSize={pageSize}
        onChange={onChange}
        hrefFor={hrefFor}
      />
    </div>
  );
}
