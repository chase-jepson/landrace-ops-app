"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Search } from "lucide-react";
import {
  listCategories,
  listSubcategoriesWithParent,
  listClassifications,
  listTopBrands,
  listBrands,
  listTopStrains,
  listStrains,
  type SubcategoryWithParent
} from "@/lib/api";
import { Input } from "@/components/ui/input";
import { MultiSelectPill, type MultiSelectOption } from "@/components/ui/multi-select-pill";
import { AsyncMultiSelectPill } from "@/components/ui/async-multi-select-pill";

interface FilterState {
  search: string;
  category: string[];
  subcategory: string[];
  classification: string[];
  brand: string[];
  strain: string[];
}

const EMPTY: FilterState = {
  search: "",
  category: [],
  subcategory: [],
  classification: [],
  brand: [],
  strain: []
};

function readParam(params: URLSearchParams, key: string): string[] {
  return params.getAll(key).filter((v) => !!v);
}

// Plan 29-14 v4: hide "Unknown" from the classification picker.
// The value still exists in the DB for products with unresolved strain data
// but users shouldn't be able to filter by it.
const CLASSIFICATION_HIDDEN = new Set(["unknown"]);

interface FilterPillsProps {
  /** Slot rendered left of the Category pill (e.g. the view toggle). */
  toggle?: ReactNode;
  /** Plan 29.1-08 (Gate 1 re-walk issue 2): when rendered inside the mobile
   *  bottom-sheet Drawer, each pill's Popover.Content needs to sit above
   *  the Drawer's --z-modal stack. FilterPillsResponsive passes this on
   *  the mobile branch only. */
  insideModal?: boolean;
}

export function FilterPills({ toggle, insideModal }: FilterPillsProps = {}): ReactElement {
  const router = useRouter();
  const params = useSearchParams();

  const [filters, setFilters] = useState<FilterState>(() => ({
    search: params.get("search") ?? "",
    category: readParam(params, "category"),
    subcategory: readParam(params, "subcategory"),
    classification: readParam(params, "classification"),
    brand: readParam(params, "brand"),
    strain: readParam(params, "strain")
  }));

  const [categories, setCategories] = useState<string[]>([]);
  const [subcategories, setSubcategories] = useState<SubcategoryWithParent[]>([]);
  const [classifications, setClassifications] = useState<string[]>([]);

  useEffect(() => {
    listCategories()
      .then((r) => setCategories(r.data))
      .catch(() => setCategories([]));
    listClassifications()
      .then((r) => setClassifications(r.data))
      .catch(() => setClassifications([]));
    listSubcategoriesWithParent()
      .then((r) => setSubcategories(r.data))
      .catch(() => setSubcategories([]));
  }, []);

  function apply(next: FilterState): void {
    const u = new URLSearchParams();
    if (next.search) u.set("search", next.search);
    for (const v of next.category) u.append("category", v);
    for (const v of next.subcategory) u.append("subcategory", v);
    for (const v of next.classification) u.append("classification", v);
    for (const v of next.brand) u.append("brand", v);
    for (const v of next.strain) u.append("strain", v);
    router.push(`/curated-catalog${u.toString() ? "?" + u.toString() : ""}`);
  }

  function set<K extends keyof FilterState>(key: K, value: FilterState[K]): void {
    const next: FilterState = { ...filters, [key]: value };
    // Clear subcategory if category changes, user likely wants fresh picks
    // within the new parent set.
    if (key === "category") next.subcategory = [];
    setFilters(next);
    apply(next);
  }

  function reset(): void {
    setFilters(EMPTY);
    apply(EMPTY);
  }

  const categoryOptions: MultiSelectOption[] = useMemo(
    () => categories.map((c) => ({ value: c, label: c })),
    [categories]
  );

  // Plan 29-14 v4: subcategory options narrow to the selected categories.
  // No category selected = show all subcategories. Alpha-sort the final
  // list so the popover is scannable.
  const subcategoryOptions: MultiSelectOption[] = useMemo(() => {
    const selected = new Set(filters.category);
    const visible =
      selected.size === 0
        ? subcategories
        : subcategories.filter((s) => selected.has(s.category_name));
    return [...visible]
      .sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      )
      .map((s) => ({ value: s.name, label: s.name }));
  }, [subcategories, filters.category]);

  const classificationOptions: MultiSelectOption[] = useMemo(
    () =>
      classifications
        .filter((c) => !CLASSIFICATION_HIDDEN.has(c.toLowerCase()))
        .map((c) => ({
          value: c,
          label: c.charAt(0).toUpperCase() + c.slice(1)
        })),
    [classifications]
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {toggle ? <div className="mr-1">{toggle}</div> : null}
      {/* Filter order (D-29-14 v2): Category, Subcategory, Brand, Classification, Strain */}
      <MultiSelectPill
        label="Category"
        options={categoryOptions}
        value={filters.category}
        onChange={(v) => set("category", v)}
        searchable
        insideModal={insideModal}
      />
      <MultiSelectPill
        label="Subcategory"
        options={subcategoryOptions}
        value={filters.subcategory}
        onChange={(v) => set("subcategory", v)}
        searchable
        insideModal={insideModal}
      />
      <AsyncMultiSelectPill
        label="Brand"
        value={filters.brand}
        onChange={(v) => set("brand", v)}
        loadDefault={async () => {
          const r = await listTopBrands(100);
          return r.data.map((b) => ({ value: b.name, label: b.name }));
        }}
        queryFn={async (q) => {
          const r = await listBrands({ search: q, limit: 50 });
          return r.data.map((b) => ({ value: b.name, label: b.name }));
        }}
        searchPlaceholder="Search brands…"
        insideModal={insideModal}
      />
      <MultiSelectPill
        label="Classification"
        options={classificationOptions}
        value={filters.classification}
        onChange={(v) => set("classification", v)}
        insideModal={insideModal}
      />
      <AsyncMultiSelectPill
        label="Strain"
        value={filters.strain}
        onChange={(v) => set("strain", v)}
        loadDefault={async () => {
          const r = await listTopStrains(100);
          return r.data.map((s) => ({ value: s.name, label: s.name }));
        }}
        queryFn={async (q) => {
          const r = await listStrains({ search: q, limit: 50 });
          return r.data.map((s) => ({ value: s.name, label: s.name }));
        }}
        searchPlaceholder="Search strains…"
        insideModal={insideModal}
      />
      <button
        type="button"
        onClick={reset}
        className="ml-1 text-sm text-text-secondary hover:text-text-primary hover:underline"
      >
        Clear All
      </button>

      {/* Search expands to fill remaining row width.
          Phase 29.1 Pitfall 7: min-w-0 below md so this input fits inside
          a 343px bottom sheet body; restore desktop min-w at md+. */}
      <div className="ml-auto min-w-0 flex-1 md:min-w-[240px] max-w-[520px]">
        <Input
          type="search"
          placeholder="Search products, brands, strains…"
          value={filters.search}
          onChange={(e) => set("search", e.target.value)}
          leadingIcon={<Search aria-hidden="true" />}
        />
      </div>
    </div>
  );
}
