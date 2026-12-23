"use client";

import { useEffect, useState, type ReactElement } from "react";
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerBody } from "@/components/ui/drawer";
import { Badge } from "@/components/ui/badge";
import { getProductDetail } from "@/lib/api";
import type { ProductDetailOut } from "@/lib/types";

interface ProductDetailDrawerProps {
  productId: string | null;
  onOpenChange: (open: boolean) => void;
}

function isClassification(c: string | null | undefined): c is "indica" | "sativa" | "hybrid" {
  return typeof c === "string" && ["indica", "sativa", "hybrid"].includes(c.toLowerCase());
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
}

function groupBy<T>(items: T[], keyOf: (item: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const item of items) {
    const k = keyOf(item);
    (out[k] ||= []).push(item);
  }
  return out;
}

export function ProductDetailDrawer({ productId, onOpenChange }: ProductDetailDrawerProps): ReactElement {
  const [data, setData] = useState<ProductDetailOut | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!productId) {
      setData(null);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getProductDetail(productId)
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "Failed to load product");
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [productId]);

  const open = productId !== null;
  const attrsByCategory = data ? groupBy(data.attributes, (a) => a.category) : {};

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerContent aria-describedby={data?.description ? "product-detail-desc" : undefined}>
        <DrawerHeader>
          <DrawerTitle>{data?.name ?? (loading ? "Loading…" : "Product")}</DrawerTitle>
          {data?.brand_name ? (
            <p className="text-sm text-mint">{data.brand_name}</p>
          ) : null}
        </DrawerHeader>
        <DrawerBody>
          {loading ? (
            <p className="text-sm text-text-muted">Loading product details…</p>
          ) : error ? (
            <p className="text-sm text-destructive">Could not load product: {error}</p>
          ) : data ? (
            <div className="space-y-6">
              {data.image_url ? (
                <div className="flex h-64 w-full items-center justify-center rounded-[var(--radius-input)] bg-surface-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={data.image_url}
                    alt={data.name}
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : null}

              {/* Meta strip */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
                {data.category_name ? <span>{data.category_name}</span> : null}
                {data.subcategory_name ? <span>· {data.subcategory_name}</span> : null}
                {data.amount && data.uom ? (
                  <span>· {data.amount} {data.uom}</span>
                ) : null}
                {isClassification(data.classification_name) ? (
                  <Badge
                    variant="classification"
                    data-classification={data.classification_name.toLowerCase() as "indica" | "sativa" | "hybrid"}
                  >
                    {capitalize(data.classification_name)}
                  </Badge>
                ) : data.classification_name ? (
                  <Badge variant="default">{data.classification_name}</Badge>
                ) : null}
              </div>

              {data.description ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-text-primary">Description</h3>
                  <p id="product-detail-desc" className="text-sm leading-relaxed text-text-secondary">
                    {data.description}
                  </p>
                </section>
              ) : null}

              {data.strain_name ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-text-primary">
                    Strain · {data.strain_name}
                    {data.breeder_name ? (
                      <span className="font-normal text-text-muted"> · bred by {data.breeder_name}</span>
                    ) : null}
                  </h3>
                  {data.strain_description ? (
                    <p className="text-sm leading-relaxed text-text-secondary">
                      {data.strain_description}
                    </p>
                  ) : null}
                </section>
              ) : null}

              {data.terpenes.length > 0 ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-text-primary">Terpenes</h3>
                  <div className="flex flex-wrap gap-2">
                    {data.terpenes.map((t) => (
                      <Badge key={t} variant="default">{t}</Badge>
                    ))}
                  </div>
                </section>
              ) : null}

              {data.cannabinoids.length > 0 ? (
                <section className="space-y-2">
                  <h3 className="text-sm font-semibold text-text-primary">Cannabinoids</h3>
                  <div className="flex flex-wrap gap-2">
                    {data.cannabinoids.map((c) => (
                      <Badge key={c} variant="default">{c}</Badge>
                    ))}
                  </div>
                </section>
              ) : null}

              {Object.keys(attrsByCategory).length > 0 ? (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold text-text-primary">Attributes</h3>
                  {Object.entries(attrsByCategory).map(([category, items]) => (
                    <div key={category} className="space-y-1.5">
                      <p className="text-xs font-medium uppercase tracking-wide text-text-muted">{category}</p>
                      <div className="flex flex-wrap gap-2">
                        {items.map((a) => (
                          <Badge key={a.name} variant="default">{a.name}</Badge>
                        ))}
                      </div>
                    </div>
                  ))}
                </section>
              ) : null}
            </div>
          ) : null}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}
