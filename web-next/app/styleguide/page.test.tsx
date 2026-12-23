import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render } from "@testing-library/react";
import StyleguidePage, { metadata } from "./page";

// Mock sonner Toaster, overlays section renders it via the Toaster mount, but
// sonner spawns portals that fight jsdom. Toast button still fires the action.
vi.mock("sonner", () => ({
  Toaster: () => null,
  toast: Object.assign(() => {}, { success: () => {}, error: () => {} }),
}));

// Mock next/link, our Link primitive wraps next/link and would otherwise
// try to hit the Next.js router in tests.
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  ),
}));

describe("Styleguide page", () => {
  let errorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it("renders all 9 section testids without console.error", () => {
    const { queryByTestId } = render(<StyleguidePage />);

    const expected = [
      "section-typography",
      "section-buttons",
      "section-inputs",
      "section-cards",
      "section-pills-badges",
      "section-link",
      "section-overlays",
      "section-data",
      "section-combobox",
    ];

    for (const id of expected) {
      expect(queryByTestId(id), `section testid ${id} should render`).not.toBeNull();
    }

    // No error-console chatter during mount
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("renders the sticky nav with 9 anchor links to #sg-*", () => {
    const { queryByTestId, container } = render(<StyleguidePage />);
    expect(queryByTestId("styleguide-nav")).not.toBeNull();
    const links = container.querySelectorAll('nav a[href^="#sg-"]');
    expect(links.length).toBe(9);
  });

  it("exports metadata.robots = { index: false, follow: false }", () => {
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
