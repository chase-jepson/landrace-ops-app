"use client";

import type { ReactElement } from "react";
import { useRouter } from "next/navigation";
import { Pager } from "@/components/ui/pager";

type SearchParams = Record<string, string | string[] | undefined>;

interface CatalogPagerProps {
  current: number;
  total: number;
  pageSize: number;
  searchParams: SearchParams;
}

/** Plan 29-14 pager wrapper that rebuilds the catalog URL with ?page=N
 *  and pushes it through next/navigation. Server component re-renders with
 *  the new offset.
 */
export function CatalogPager({
  current,
  total,
  pageSize,
  searchParams
}: CatalogPagerProps): ReactElement | null {
  const router = useRouter();

  const hrefFor = (page: number): string => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(searchParams)) {
      if (k === "page") continue;
      if (v === undefined) continue;
      if (Array.isArray(v)) v.forEach((x) => u.append(k, x));
      else u.set(k, v);
    }
    if (page > 1) u.set("page", String(page));
    return `/curated-catalog${u.toString() ? "?" + u.toString() : ""}`;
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
