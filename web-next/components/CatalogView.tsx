"use client";

import { useState, type ReactElement } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CatalogTable } from "@/components/CatalogTable";
import { ProductDetailDrawer } from "@/components/ProductDetailDrawer";
import type { ProductOut } from "@/lib/types";

interface CatalogViewProps {
  tableRows: ProductOut[];
  cardRows: ProductOut[];
  isEmpty: boolean;
}

function isClassification(c: unknown): c is "indica" | "sativa" | "hybrid" {
  return typeof c === "string" && ["indica", "sativa", "hybrid"].includes(c.toLowerCase());
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

export function CatalogView({ tableRows, cardRows, isEmpty }: CatalogViewProps): ReactElement {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <>
      {/* Table view, default */}
      <div data-view="table" className="flex flex-col min-h-0">
        <CatalogTable products={tableRows} onRowClick={(p) => setSelectedId(p.id)} />
      </div>

      {/* Card view */}
      <div data-view="card" className="flex flex-col">
        {isEmpty ? (
          <Card className="p-8 text-center">
            <p className="text-sm text-text-secondary">No products match the current filters.</p>
          </Card>
        ) : (
          <>
            <h2 className="sr-only">Products</h2>
            <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
              {cardRows.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    aria-label={`View details for ${p.name}`}
                    className="block w-full text-left rounded-[var(--radius-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
                  >
                    <Card variant="hover" className="flex h-full flex-col gap-2 overflow-hidden p-4">
                      {p.image_url ? (
                        <div className="mb-3 flex h-40 w-full items-center justify-center rounded-[var(--radius-input)] bg-surface-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={p.image_url}
                            alt={p.name}
                            className="max-h-full max-w-full object-contain"
                            loading="lazy"
                          />
                        </div>
                      ) : (
                        <div className="mb-3 flex h-40 items-center justify-center rounded-[var(--radius-input)] bg-surface-1 text-xs text-text-muted">
                          No image
                        </div>
                      )}
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="flex-1 text-base font-semibold text-text-primary">{p.name}</h3>
                        {isClassification(p.classification_name) ? (
                          <Badge
                            variant="classification"
                            data-classification={p.classification_name.toLowerCase() as "indica" | "sativa" | "hybrid"}
                          >
                            {capitalize(p.classification_name)}
                          </Badge>
                        ) : p.classification_name ? (
                          <Badge variant="default">{p.classification_name}</Badge>
                        ) : null}
                      </div>
                      {p.brand_name ? (
                        <p className="text-sm text-mint">{p.brand_name}</p>
                      ) : null}
                      <p className="text-xs text-text-muted">
                        {[p.category_name, p.subcategory_name].filter(Boolean).join(" · ")}
                      </p>
                      {p.amount && p.uom ? (
                        <p className="text-xs text-text-muted">
                          {p.amount} {p.uom}
                        </p>
                      ) : null}
                    </Card>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <ProductDetailDrawer
        productId={selectedId}
        onOpenChange={(open) => {
          if (!open) setSelectedId(null);
        }}
      />
    </>
  );
}
