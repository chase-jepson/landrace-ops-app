import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { ProductDetailDrawer } from "@/components/ProductDetailDrawer";
import type { ProductDetailOut } from "@/lib/types";

const BASE: ProductDetailOut = {
  id: "p-1",
  name: "Blue Dream 1g",
  description: "A balanced hybrid pre-roll.",
  image_url: null,
  amount: "1",
  uom: "g",
  brand_id: "b-1",
  brand_name: "Acme",
  strain_id: "s-1",
  strain_name: "Blue Dream",
  strain_description: "Sativa-leaning hybrid with berry notes.",
  breeder_name: "Sample Breeder",
  category_id: "c-1",
  category_name: "Flower",
  subcategory_id: "sc-1",
  subcategory_name: "Pre-Roll",
  classification_id: "cls-1",
  classification_name: "hybrid",
  attributes: [],
  cannabinoids: ["THC"],
  concentrate_types: [],
  terpenes: ["Myrcene", "Limonene"]
};

vi.mock("@/lib/api", () => ({
  getProductDetail: vi.fn(async (id: string) => {
    if (id === "no-strain") {
      return {
        ...BASE,
        id,
        strain_id: null,
        strain_name: null,
        strain_description: null,
        breeder_name: null,
        terpenes: []
      };
    }
    return { ...BASE, id };
  })
}));

describe("ProductDetailDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders product details when opened with an id", async () => {
    render(<ProductDetailDrawer productId="p-1" onOpenChange={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText("Blue Dream 1g")).toBeInTheDocument();
    });
    expect(screen.getByText("Acme")).toBeInTheDocument();
    expect(screen.getByText("A balanced hybrid pre-roll.")).toBeInTheDocument();
    expect(screen.getByText(/Strain · Blue Dream/)).toBeInTheDocument();
    expect(screen.getByText("Sativa-leaning hybrid with berry notes.")).toBeInTheDocument();
    expect(screen.getByText("Myrcene")).toBeInTheDocument();
    expect(screen.getByText("Limonene")).toBeInTheDocument();
    expect(screen.getByText("THC")).toBeInTheDocument();
  });

  it("hides strain + terpene sections when product has no strain", async () => {
    render(<ProductDetailDrawer productId="no-strain" onOpenChange={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText("Blue Dream 1g")).toBeInTheDocument();
    });
    expect(screen.queryByText(/Strain ·/)).not.toBeInTheDocument();
    expect(screen.queryByText("Terpenes")).not.toBeInTheDocument();
  });

  it("calls onOpenChange(false) when Escape is pressed", async () => {
    const onOpenChange = vi.fn();
    render(<ProductDetailDrawer productId="p-1" onOpenChange={onOpenChange} />);

    await waitFor(() => {
      expect(screen.getByText("Blue Dream 1g")).toBeInTheDocument();
    });

    fireEvent.keyDown(document.body, { key: "Escape", code: "Escape" });

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it("renders nothing visible when productId is null", () => {
    render(<ProductDetailDrawer productId={null} onOpenChange={() => {}} />);
    expect(screen.queryByText("Blue Dream 1g")).not.toBeInTheDocument();
  });
});
