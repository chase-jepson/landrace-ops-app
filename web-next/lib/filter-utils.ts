/**
 * Phase 29.1 (MOB-06): count the number of active filter "categories" for the
 * Filters trigger button's count badge and aria-label.
 *
 * One category = one unit regardless of how many values are selected. Matches
 * the desktop FilterPill UX where each pill carries its own per-pill count and
 * the trigger badge is a rollup.
 */

import type { ReadonlyURLSearchParams } from "next/navigation";

export function countCatalogFilters(
  searchParams: URLSearchParams | ReadonlyURLSearchParams
): number {
  let n = 0;
  if ((searchParams.get("search") ?? "").trim()) n += 1;
  if (searchParams.getAll("category").length > 0) n += 1;
  if (searchParams.getAll("subcategory").length > 0) n += 1;
  if (searchParams.getAll("classification").length > 0) n += 1;
  if (searchParams.getAll("brand").length > 0) n += 1;
  if (searchParams.getAll("strain").length > 0) n += 1;
  return n;
}

export function countMarketScanFilters(
  states: string[],
  licenseTypes: string[],
  search: string
): number {
  let n = 0;
  if (states.length > 0) n += 1;
  if (licenseTypes.length > 0) n += 1;
  if (search.trim()) n += 1;
  return n;
}

export function countAcademyFilters(query: string): number {
  return query.trim().length >= 2 ? 1 : 0;
}
