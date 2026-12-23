import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { CalendarContextCallout } from "@/components/compare/CalendarContextCallout";
import type { CalendarContext } from "@/lib/compare/report";

const POST_420_CONTEXT: CalendarContext = {
  current_mode:
    "post-event markdown ladder, work down the spring inventory bulge",
  next_peak: { name: "7/10", date: "Jul 10, 2026", weeks_until: 9 },
  caveat: null,
};

describe("CalendarContextCallout (PR 5.5 #254)", () => {
  it("renders the current mode line and next peak countdown", () => {
    render(<CalendarContextCallout context={POST_420_CONTEXT} />);

    expect(
      screen.getByTestId("calendar-context-callout"),
    ).toBeInTheDocument();
    expect(screen.getByText(/markdown ladder/)).toBeInTheDocument();
    expect(screen.getByText(/7\/10/)).toBeInTheDocument();
    expect(screen.getByText(/9 weeks out/)).toBeInTheDocument();
  });

  it("renders the optional caveat when the backend emits one", () => {
    const ctx: CalendarContext = {
      current_mode:
        "concentrate vendor commitments lock early June for the 7/10 oil-day push",
      next_peak: { name: "7/10", date: "Jul 10, 2026", weeks_until: 4 },
      caveat:
        "Calendar caveat: 7/10 sits 4 weeks out. Multi-week actions like brand pickups or assortment expansion may collide with the commitment window, consider sliding them to the post-event reorder cycle.",
    };

    render(<CalendarContextCallout context={ctx} />);

    expect(screen.getByText(/Calendar caveat/)).toBeInTheDocument();
    expect(screen.getByText(/commitment window/)).toBeInTheDocument();
  });

  it("returns null when context is null", () => {
    const { container } = render(
      <CalendarContextCallout context={null} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("returns null when context lacks current_mode", () => {
    const { container } = render(
      <CalendarContextCallout
        context={{
          current_mode: "",
          next_peak: null,
          caveat: null,
        }}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("supports a print variant without the mint border", () => {
    render(
      <CalendarContextCallout context={POST_420_CONTEXT} forPrint />,
    );
    const section = screen.getByTestId("calendar-context-callout");
    expect(section.className).not.toMatch(/mint-soft/);
  });

  it("singularizes the weeks_until copy when exactly 1 week out", () => {
    const ctx: CalendarContext = {
      current_mode:
        "concentrate vendor commitments lock early June for the 7/10 oil-day push",
      next_peak: { name: "7/10", date: "Jul 10, 2026", weeks_until: 1 },
      caveat: null,
    };

    render(<CalendarContextCallout context={ctx} />);

    expect(screen.getByText(/1 week out/)).toBeInTheDocument();
  });

  it("contains no em-dash or en-dash in user-facing copy", () => {
    render(<CalendarContextCallout context={POST_420_CONTEXT} />);
    const section = screen.getByTestId("calendar-context-callout");
    expect(section.textContent ?? "").not.toMatch(/[–—]/);
  });
});
