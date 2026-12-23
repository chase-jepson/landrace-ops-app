import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Suspense } from "react";
import { cookies } from "next/headers";
import { FilterPillsResponsive } from "@/components/FilterPillsResponsive";
import { ProductGrid } from "@/components/ProductGrid";
import { CatalogViewToggle } from "@/components/CatalogViewToggle";
import { requireFeature } from "@/lib/auth/require-feature";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Curated Catalog"
};

type SearchParams = Record<string, string | string[] | undefined>;

interface CatalogPageProps {
  searchParams: Promise<SearchParams>;
}

export default async function CatalogPage({
  searchParams
}: CatalogPageProps): Promise<ReactElement> {
  await requireFeature("curated_catalog_enabled");
  const sp = await searchParams;
  const cookieStore = await cookies();
  const rawView = cookieStore.get("catalog_view")?.value;
  const initialView: "table" | "card" = rawView === "card" ? "card" : "table";

  return (
    <div className="-my-4 flex flex-col gap-5">
      {/* Phase 3.6 a11y P3.5 (H-13): per-route H1 lives in <main>, not the
          topbar. Visually hidden because the existing visual hierarchy uses
          the filter row + product grid as the page anchor; the H1 is here
          purely for screen-reader heading-list navigation and landmark
          semantics. */}
      <h1 className="sr-only">Curated Catalog</h1>
      <Suspense fallback={<div className="text-sm text-text-muted">Loading filters…</div>}>
        <FilterPillsResponsive toggle={<CatalogViewToggle initialView={initialView} />} />
      </Suspense>

      <ProductGrid searchParams={sp} />
    </div>
  );
}
