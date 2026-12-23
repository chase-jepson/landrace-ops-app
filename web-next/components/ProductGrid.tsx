import type { ReactElement } from "react";
import { cookies } from "next/headers";
import { listProducts, type ListProductsParams } from "@/lib/api";
import type { ProductOut } from "@/lib/types";
import { CatalogView } from "@/components/CatalogView";
import { CatalogPager } from "@/components/CatalogPager";

type SearchParams = Record<string, string | string[] | undefined>;

interface ProductGridProps {
  searchParams: SearchParams;
}

// Plan 29-14 v4: per-view page sizes. Table shows 23 rows (the last two
// were the page-scrolling overflow); card view shows 15 (5 cols × 3 rows).
const TABLE_PAGE_SIZE = 23;
const CARD_PAGE_SIZE = 15;
const MAX_PAGE_SIZE = Math.max(TABLE_PAGE_SIZE, CARD_PAGE_SIZE);

function first(v: string | string[] | undefined): string | undefined {
  if (Array.isArray(v)) return v[0];
  return v;
}

function toArray(v: string | string[] | undefined): string[] | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) return v.filter((x) => !!x);
  return v ? [v] : undefined;
}

function parsePage(v: string | string[] | undefined): number {
  const s = first(v);
  const n = s ? parseInt(s, 10) : 1;
  return Number.isFinite(n) && n >= 1 ? n : 1;
}

function toParams(
  sp: SearchParams,
  page: number,
  pageSize: number
): ListProductsParams {
  return {
    search: first(sp.search),
    category: toArray(sp.category),
    subcategory: toArray(sp.subcategory),
    classification: toArray(sp.classification),
    brand: toArray(sp.brand),
    strain: toArray(sp.strain),
    limit: pageSize,
    offset: (page - 1) * pageSize,
    sort_by: "default"
  };
}

export async function ProductGrid({ searchParams }: ProductGridProps): Promise<ReactElement> {
  const page = parsePage(searchParams.page);

  const cookieStore = await cookies();
  const rawView = cookieStore.get("catalog_view")?.value;
  const view: "table" | "card" = rawView === "card" ? "card" : "table";
  const activePageSize = view === "card" ? CARD_PAGE_SIZE : TABLE_PAGE_SIZE;

  // Fetch enough rows to fill the active view. Always ask for MAX_PAGE_SIZE
  // so a toggle from card->table still has the 25 rows it needs without a
  // round-trip. Offset uses the active-view page size so ?page=N is
  // consistent with whichever view is currently active.
  const result = await listProducts({
    ...toParams(searchParams, page, activePageSize),
    limit: MAX_PAGE_SIZE
  });
  const products: ProductOut[] = result.data;
  const total = result.total ?? products.length;

  const tableRows = products.slice(0, TABLE_PAGE_SIZE);
  const cardRows = products.slice(0, CARD_PAGE_SIZE);

  const isEmpty = products.length === 0;

  return (
    <section
      className="catalog-view-root flex min-h-[calc(100vh-12rem)] flex-1 flex-col gap-5"
      data-current-view={view}
      id="catalog-view-root"
    >
      <CatalogView tableRows={tableRows} cardRows={cardRows} isEmpty={isEmpty} />

      {/* Pager nudged up slightly so the 23-row table fits in the viewport
          without the browser adding a page scrollbar. pb-2 matches the top
          space above the filter pills. */}
      <div className="mt-auto pt-3 pb-2">
        <CatalogPager
          current={page}
          total={total}
          pageSize={activePageSize}
          searchParams={searchParams}
        />
      </div>
    </section>
  );
}
