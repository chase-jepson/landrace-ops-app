"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactElement
} from "react";
import { createBrowserClient } from "@/lib/supabase-browser";
import { DispensaryViewToggle, type DispensaryView } from "@/components/DispensaryViewToggle";
import { DispensaryTable } from "@/components/DispensaryTable";
import { CompareWizardModal } from "@/components/compare/CompareWizardModal";
import { MultiSelectPill } from "@/components/ui/multi-select-pill";
import { Pager } from "@/components/ui/pager";
import {
  Drawer,
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
} from "@/components/ui/drawer";
import { FilterPill } from "@/components/ui/filter-pill";
import { countMarketScanFilters } from "@/lib/filter-utils";
import { listDispensaries } from "@/lib/api";
import type { DispensaryOut } from "@/lib/types";

const DispensaryMap = dynamic(
  () => import("@/components/DispensaryMap").then((m) => m.DispensaryMap),
  { ssr: false, loading: () => <div className="text-sm text-text-muted">Loading map…</div> }
);

const US_STATES = [
  { value: "AL", label: "Alabama" }, { value: "AK", label: "Alaska" },
  { value: "AZ", label: "Arizona" }, { value: "AR", label: "Arkansas" },
  { value: "CA", label: "California" }, { value: "CO", label: "Colorado" },
  { value: "CT", label: "Connecticut" }, { value: "DE", label: "Delaware" },
  { value: "FL", label: "Florida" }, { value: "GA", label: "Georgia" },
  { value: "HI", label: "Hawaii" }, { value: "ID", label: "Idaho" },
  { value: "IL", label: "Illinois" }, { value: "IN", label: "Indiana" },
  { value: "IA", label: "Iowa" }, { value: "KS", label: "Kansas" },
  { value: "KY", label: "Kentucky" }, { value: "LA", label: "Louisiana" },
  { value: "ME", label: "Maine" }, { value: "MD", label: "Maryland" },
  { value: "MA", label: "Massachusetts" }, { value: "MI", label: "Michigan" },
  { value: "MN", label: "Minnesota" }, { value: "MS", label: "Mississippi" },
  { value: "MO", label: "Missouri" }, { value: "MT", label: "Montana" },
  { value: "NE", label: "Nebraska" }, { value: "NV", label: "Nevada" },
  { value: "NH", label: "New Hampshire" }, { value: "NJ", label: "New Jersey" },
  { value: "NM", label: "New Mexico" }, { value: "NY", label: "New York" },
  { value: "NC", label: "North Carolina" }, { value: "ND", label: "North Dakota" },
  { value: "OH", label: "Ohio" }, { value: "OK", label: "Oklahoma" },
  { value: "OR", label: "Oregon" }, { value: "PA", label: "Pennsylvania" },
  { value: "RI", label: "Rhode Island" }, { value: "SC", label: "South Carolina" },
  { value: "SD", label: "South Dakota" }, { value: "TN", label: "Tennessee" },
  { value: "TX", label: "Texas" }, { value: "UT", label: "Utah" },
  { value: "VT", label: "Vermont" }, { value: "VA", label: "Virginia" },
  { value: "WA", label: "Washington" }, { value: "WV", label: "West Virginia" },
  { value: "WI", label: "Wisconsin" }, { value: "WY", label: "Wyoming" },
  { value: "DC", label: "District of Columbia" }
];

const LICENSE_TYPES = [
  { value: "recreational", label: "Recreational" },
  { value: "medical", label: "Medical" },
  { value: "both", label: "Both" }
];

const VIEW_COOKIE = "market_scan_view";
const TABLE_PAGE_SIZE = 23;

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const rows = document.cookie.split(";").map((p) => p.trim());
  for (const r of rows) {
    if (r.startsWith(`${name}=`)) return decodeURIComponent(r.slice(name.length + 1));
  }
  return null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:";
  document.cookie =
    `${name}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax${secure ? "; secure" : ""}`;
}

// Migrate legacy cookie values (was "grid" | "map", now "table" | "map")
function normalizeView(raw: string | null): DispensaryView {
  if (raw === "map") return "map";
  return "table";
}

export function MarketScanClient(): ReactElement {
  const router = useRouter();
  const [view, setView] = useState<DispensaryView>("table");
  const [states, setStates] = useState<string[]>([]);
  const [licenseTypes, setLicenseTypes] = useState<string[]>([]);
  const [search, setSearch] = useState<string>("");
  const [debouncedSearch, setDebouncedSearch] = useState<string>("");
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  // #345 free-account gate. null = still resolving; true/false once known.
  // Start a comparison only when signed in; otherwise route to the free
  // signup with a return-to here.
  const [signedIn, setSignedIn] = useState<boolean | null>(null);

  // Table-view state
  const [page, setPage] = useState<number>(1);
  const [rows, setRows] = useState<DispensaryOut[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    setView(normalizeView(readCookie(VIEW_COOKIE)));
  }, []);

  // #345: resolve auth once so the Start comparison buttons can gate. Read via
  // the browser client (same pattern as CompareWizardModal's seed loader).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createBrowserClient();
      const { data } = await supabase.auth.getUser();
      if (!cancelled) setSignedIn(!!data.user);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Gate the comparison entry: signed-in opens the wizard; anonymous goes to
  // the free signup with a return-to back here. While auth is still resolving
  // (null), send to signup rather than flashing the modal to a logged-out user.
  const onStartCompare = useCallback(() => {
    if (signedIn) {
      setCompareOpen(true);
    } else {
      router.push("/signup?next=/market-scan");
    }
  }, [signedIn, router]);

  // 250ms debounce on the search input so we don't thrash the API on every
  // keystroke. The API's ILIKE pass is cheap (~30ms on 15K rows) but the
  // debounce also keeps the UI from flickering loading states.
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 250);
    return () => clearTimeout(t);
  }, [search]);

  const onViewChange = useCallback((v: DispensaryView) => {
    setView(v);
    writeCookie(VIEW_COOKIE, v);
  }, []);

  const onResetFilters = useCallback(() => {
    setStates([]);
    setLicenseTypes([]);
    setSearch("");
    setPage(1);
  }, []);

  // Reset to page 1 whenever filters change.
  const statesKey = useMemo(() => states.join(","), [states]);
  const ltKey = useMemo(() => licenseTypes.join(","), [licenseTypes]);

  useEffect(() => {
    setPage(1);
  }, [statesKey, ltKey, debouncedSearch]);

  // Fetch for table view. Skip when map view is active, the map uses its
  // own bulk geojson endpoint.
  useEffect(() => {
    if (view !== "table") return;
    let cancelled = false;
    setLoading(true);
    listDispensaries({
      state: states.length ? states : undefined,
      license_type: licenseTypes.length ? licenseTypes : undefined,
      search: debouncedSearch.length >= 2 ? debouncedSearch : undefined,
      limit: TABLE_PAGE_SIZE,
      offset: (page - 1) * TABLE_PAGE_SIZE
    })
      .then((r) => {
        if (cancelled) return;
        setRows(r.data);
        setTotal(r.total ?? r.data.length);
      })
      .catch(() => {
        if (!cancelled) {
          setRows([]);
          setTotal(0);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [view, statesKey, ltKey, debouncedSearch, page]);

  const activeCount = countMarketScanFilters(states, licenseTypes, search);

  return (
    <div className="-my-4 flex min-h-[calc(100vh-7rem)] flex-col gap-5">
      {/* Phase 3.6 a11y P3.5 (H-13): per-route H1 lives in <main>, not the
          topbar. Visually hidden because the existing visual hierarchy uses
          the toolbar + map/table as the page anchor; the H1 here gives
          screen-reader heading-list navigation a target inside the main
          landmark. */}
      <h1 className="sr-only">Market Scan</h1>
      {/* #345 free-account gate: signed-out visitors can browse the directory
          but must create a free profile to run a scan. Banner only renders
          once auth resolves to "signed out" (not during the null resolving
          state) so it never flashes for logged-in users. */}
      {signedIn === false ? (
        <div className="flex flex-col items-start gap-3 rounded-[var(--radius-card)] border border-mint-glow bg-mint-soft/40 px-4 py-3 text-sm text-text-primary sm:flex-row sm:items-center sm:justify-between">
          <span>
            Pressure-test your menu against your nearest competition. Create a free
            account to run your first scan.
          </span>
          <Link
            href="/signup?next=/market-scan"
            className="inline-flex shrink-0 items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            Lead your market
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      ) : null}
      {/* Toolbar row, view toggle always visible (operationally critical).
          md+: full inline filter row.
          <md: only view toggle + Filters trigger (sheet hosts the rest). */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="mr-1">
          <DispensaryViewToggle value={view} onChange={onViewChange} />
        </div>

        {/* Desktop inline filters (byte-identical to today). */}
        <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2 md:flex-1">
          <MultiSelectPill
            label="State"
            options={US_STATES}
            value={states}
            onChange={setStates}
            searchable
          />
          <MultiSelectPill
            label="License"
            options={LICENSE_TYPES}
            value={licenseTypes}
            onChange={setLicenseTypes}
          />
          <button
            type="button"
            onClick={onResetFilters}
            className="ml-1 text-sm text-text-secondary hover:text-text-primary hover:underline"
          >
            Clear All
          </button>
          <div className="ml-auto min-w-[240px] flex-1 max-w-[520px]">
            <input
              type="search"
              role="searchbox"
              aria-label="Search dispensaries"
              placeholder="Search dispensaries by name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
            />
          </div>
          <button
            type="button"
            onClick={onStartCompare}
            data-testid="start-compare-cta"
            className="shrink-0 rounded-[var(--radius-input)] border border-mint-glow bg-mint-soft px-4 py-2 text-sm font-semibold text-mint transition hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            Start comparison
          </button>
        </div>

        {/* Mobile: Filters trigger → bottom sheet with same controls.
            Shared state (setStates / setLicenseTypes / setSearch) means the
            sheet live-applies via the same effect chain as desktop. */}
        <button
          type="button"
          onClick={onStartCompare}
          data-testid="start-compare-cta-mobile"
          className="ml-auto shrink-0 rounded-[var(--radius-input)] border border-mint-glow bg-mint-soft px-3 py-2 text-xs font-semibold text-mint md:hidden"
        >
          Compare
        </button>
        <div className="md:hidden">
          <Drawer>
            <DrawerTrigger asChild>
              <FilterPill
                label="Filters"
                count={activeCount > 0 ? activeCount : undefined}
                aria-label={
                  activeCount > 0
                    ? `Open filters, ${activeCount} active`
                    : "Open filters"
                }
                className="!h-11"
              />
            </DrawerTrigger>
            <DrawerContent side="bottom">
              <DrawerHeader>
                <DrawerTitle>Filters</DrawerTitle>
              </DrawerHeader>
              <DrawerBody className="flex flex-col gap-3">
                <MultiSelectPill
                  label="State"
                  options={US_STATES}
                  value={states}
                  onChange={setStates}
                  searchable
                  insideModal
                />
                <MultiSelectPill
                  label="License"
                  options={LICENSE_TYPES}
                  value={licenseTypes}
                  onChange={setLicenseTypes}
                  insideModal
                />
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="self-start text-sm text-text-secondary hover:text-text-primary hover:underline"
                >
                  Clear All
                </button>
                <div className="min-w-0">
                  <input
                    type="search"
                    role="searchbox"
                    aria-label="Search dispensaries"
                    placeholder="Search dispensaries by name…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus-visible:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                  />
                </div>
              </DrawerBody>
            </DrawerContent>
          </Drawer>
        </div>
      </div>

      {view === "table" ? (
        <>
          {loading && rows.length === 0 ? (
            <p className="text-sm text-text-muted">Loading dispensaries…</p>
          ) : (
            <DispensaryTable dispensaries={rows} />
          )}
          <div className="mt-auto pt-4">
            <Pager
              current={page}
              total={total}
              pageSize={TABLE_PAGE_SIZE}
              onChange={setPage}
            />
          </div>
        </>
      ) : (
        <DispensaryMap
          states={states}
          licenseTypes={licenseTypes}
        />
      )}

      <CompareWizardModal open={compareOpen} onOpenChange={setCompareOpen} />
    </div>
  );
}
