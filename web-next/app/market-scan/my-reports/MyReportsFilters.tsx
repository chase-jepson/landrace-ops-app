"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactElement } from "react";
import { Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { MultiSelectPill } from "@/components/ui/multi-select-pill";

export interface FilterOption {
  value: string;
  label: string;
}

interface MyReportsFiltersProps {
  /** Distinct store names available for the current user. */
  stores: FilterOption[];
  /** Distinct cities. */
  cities: FilterOption[];
  /** Distinct states. */
  states: FilterOption[];
  /** Available status values (display labels e.g. "Processing"/"Completed"). */
  statuses: FilterOption[];
  /** Current selections, hydrated from server-side searchParams. */
  current: {
    q: string;
    store: string;
    city: string;
    state: string;
    status: string;
  };
}

/**
 * URL-driven filter bar for /market-scan/my-reports. Pill-style filters
 * on the left, free-text search on the right (issues #275, #276 follow-up).
 *
 * Each filter is single-select, but renders via MultiSelectPill so the
 * visual matches /curated-catalog. We pass `value` as an array of 0 or 1
 * entries and constrain `onChange` to the latest selection.
 */
export function MyReportsFilters({
  stores,
  cities,
  states,
  statuses,
  current,
}: MyReportsFiltersProps): ReactElement {
  const router = useRouter();
  const [q, setQ] = useState(current.q);

  function pushParams(overrides: Partial<typeof current>): void {
    const next = { ...current, ...overrides };
    const params = new URLSearchParams();
    if (next.q) params.set("q", next.q);
    if (next.store) params.set("store", next.store);
    if (next.city) params.set("city", next.city);
    if (next.state) params.set("state", next.state);
    if (next.status) params.set("status", next.status);
    const qs = params.toString();
    router.push(qs ? `/market-scan/my-reports?${qs}` : "/market-scan/my-reports");
  }

  // Single-select adapter for MultiSelectPill: take the LAST selection.
  // When the user clicks an already-selected option (which the popover
  // toggles off via array reduction), the array is empty and we clear
  // the filter.
  function setSingle(
    key: "store" | "city" | "state" | "status",
    next: string[],
  ): void {
    const value = next.length === 0 ? "" : next[next.length - 1];
    pushParams({ [key]: value } as Partial<typeof current>);
  }

  // Debounce free-text search so each keystroke doesn't push a route.
  useEffect(() => {
    if (q === current.q) return;
    const handle = setTimeout(() => {
      pushParams({ q });
    }, 300);
    return () => clearTimeout(handle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const hasAny =
    !!current.q || !!current.store || !!current.city || !!current.state || !!current.status;

  function clearAll(): void {
    setQ("");
    router.push("/market-scan/my-reports");
  }

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      data-testid="my-reports-filters"
    >
      <MultiSelectPill
        label="Store"
        options={stores}
        value={current.store ? [current.store] : []}
        onChange={(v) => setSingle("store", v)}
        searchable
      />
      <MultiSelectPill
        label="City"
        options={cities}
        value={current.city ? [current.city] : []}
        onChange={(v) => setSingle("city", v)}
        searchable
      />
      <MultiSelectPill
        label="State"
        options={states}
        value={current.state ? [current.state] : []}
        onChange={(v) => setSingle("state", v)}
      />
      <MultiSelectPill
        label="Status"
        options={statuses}
        value={current.status ? [current.status] : []}
        onChange={(v) => setSingle("status", v)}
      />
      {hasAny ? (
        <button
          type="button"
          onClick={clearAll}
          className="ml-1 text-sm text-text-secondary hover:text-text-primary hover:underline"
          data-testid="my-reports-filter-clear"
        >
          Clear All
        </button>
      ) : null}
      <div className="ml-auto min-w-0 flex-1 md:min-w-[240px] max-w-[520px]">
        <Input
          type="search"
          placeholder="Search store, city, state..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          leadingIcon={<Search aria-hidden="true" />}
          data-testid="my-reports-filter-search"
        />
      </div>
    </div>
  );
}
