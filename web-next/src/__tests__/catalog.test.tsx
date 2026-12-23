import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// ProductGrid now reads catalog_view cookie. Stub the request-scoped API.
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined })
}));

// Plan 29-14 CatalogPager uses next/navigation useRouter, stub it so the
// server-component test can render without a real App Router context.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() })
}));

vi.mock("@/lib/api", () => ({
  listProducts: vi.fn(async () => ({
    data: [
      {
        id: "p1",
        name: "Blue Dream",
        description: null,
        image_url: null,
        amount: "3.5",
        uom: "g",
        brand_id: "b1",
        brand_name: "Acme",
        strain_id: null,
        strain_name: null,
        category_id: "c1",
        category_name: "Flower",
        subcategory_id: null,
        subcategory_name: null,
        classification_id: null,
        classification_name: null,
        attributes: [],
        cannabinoids: [],
        concentrate_types: []
      }
    ],
    next_cursor: null,
    has_more: false,
    total: 1
  }))
}));

import { ProductGrid } from "@/components/ProductGrid";

describe("REQ-FE-01: catalog page hydrates without errors", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("renders a ProductGrid with one product and no hydration/console errors", async () => {
    const ui = await ProductGrid({ searchParams: {} });
    render(ui);
    // Both table + card layouts render server-side so the product name + brand
    // appear twice (toggle is CSS-only, instant on click, no re-render/re-fetch).
    expect((await screen.findAllByText("Blue Dream")).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Acme").length).toBeGreaterThanOrEqual(1);
    expect(console.error).not.toHaveBeenCalled();
  });
});
