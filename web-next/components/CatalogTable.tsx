import type { ReactElement } from "react";
import { DataGrid, type DataGridColumn } from "@/components/ui/data-grid";
import { Badge } from "@/components/ui/badge";
import type { ProductOut } from "@/lib/types";

function isClassification(c: unknown): c is "indica" | "sativa" | "hybrid" {
  return typeof c === "string" && ["indica", "sativa", "hybrid"].includes(c.toLowerCase());
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function formatAmount(row: ProductOut): string {
  if (!row.amount) return "-";
  const uom = row.uom ?? "";
  return `${row.amount}${uom}`;
}

// Plan 29-14 (v2, 2026-04-22): column order
// Category, Subcategory, Brand (normal), Product Name (white), Classification, Strain, Amount.
// Server sorts via sort_by=default (category → brand → name), no client re-sort.
const COLUMNS: DataGridColumn<ProductOut>[] = [
  {
    key: "category_name",
    header: "Category",
    render: (r) => r.category_name ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "subcategory_name",
    header: "Subcategory",
    render: (r) => r.subcategory_name ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "brand_name",
    header: "Brand",
    render: (r) => r.brand_name ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "name",
    header: "Product Name",
    // font-medium was too bold; match styleguide reference.
    className: "text-text-primary"
  },
  {
    key: "classification_name",
    header: "Classification",
    render: (r) => {
      const c = r.classification_name;
      if (!c) return "-";
      if (isClassification(c)) {
        return (
          <Badge
            variant="classification"
            data-classification={c.toLowerCase() as "indica" | "sativa" | "hybrid"}
          >
            {capitalize(c)}
          </Badge>
        );
      }
      return <Badge variant="default">{c}</Badge>;
    }
  },
  {
    key: "strain_name",
    header: "Strain",
    render: (r) => r.strain_name ?? "-",
    className: "text-text-secondary"
  },
  {
    key: "amount",
    header: "Amount",
    render: formatAmount,
    className: "text-text-secondary"
  }
];

interface CatalogTableProps {
  products: ProductOut[];
  onRowClick?: (row: ProductOut) => void;
}

export function CatalogTable({ products, onRowClick }: CatalogTableProps): ReactElement {
  // Plan 29.1-08 (Gate 1 re-walk issue 3): /curated-catalog needs horizontal
  // scroll on mobile WITHOUT a sticky first column. 29.1-07 dropped
  // `responsive` entirely which killed both sticky AND the overflow wrapper,
  // so the table stopped scrolling. DataGrid now supports `scroll-only` which
  // keeps overflow-x-auto + mask fade but skips the sticky behavior.
  return (
    <DataGrid<ProductOut>
      columns={COLUMNS}
      rows={products}
      rowKey={(r) => r.id}
      emptyMessage="No products match the current filters."
      scrollable={false}
      responsive="scroll-only"
      onRowClick={onRowClick}
      // Phase 3.6 a11y H-3 + H-11: per-row aria-label so screen-reader
      // users can tell rows apart when activating the detail drawer.
      getRowLabel={(p) => {
        const parts = [
          `View details for ${p.name}`,
          p.brand_name ? `by ${p.brand_name}` : null,
        ].filter(Boolean);
        return parts.join(" ");
      }}
    />
  );
}
