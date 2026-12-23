import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { DockCta } from "@/components/homepage/dock-cta";

describe("DockCta", () => {
  it("renders the CTA label linking to the sign-up destination", () => {
    render(<DockCta href="/signup" label="Lead your market" />);
    const link = screen.getByRole("link", { name: /lead your market/i });
    expect(link).toHaveAttribute("href", "/signup");
  });
});
