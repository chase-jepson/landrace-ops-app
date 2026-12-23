import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { FederalTriggerPanel } from "@/components/compare/FederalTriggerPanel";
import type { FederalTriggerContext } from "@/lib/compare/report";

const SAMPLE_CONTEXT: FederalTriggerContext = {
  events: [
    {
      date: "2026-06-29",
      label: "DEA full-rescheduling hearing",
      why: "Outcome shapes federal banking access and 280E posture.",
      weeks_until: 7,
    },
    {
      date: "2026-09-30",
      label: "Farm Bill hemp-Delta reset deadline",
      why: "Closes the 2018 hemp loophole - hemp-derived intoxicant pressure eases.",
      weeks_until: 20,
    },
  ],
  synthesis: "Plan against triggers, not the calendar.",
};

describe("FederalTriggerPanel (issue #307)", () => {
  it("renders each editorial event with date, label, and why", () => {
    render(<FederalTriggerPanel context={SAMPLE_CONTEXT} />);

    expect(screen.getByTestId("federal-trigger-panel")).toBeInTheDocument();
    expect(screen.getByText(/DEA full-rescheduling hearing/)).toBeInTheDocument();
    expect(screen.getByText(/Farm Bill hemp-Delta reset deadline/)).toBeInTheDocument();
    expect(screen.getByText(/2026-06-29 \(7 weeks out\)/)).toBeInTheDocument();
    expect(
      screen.getByText(/280E posture/),
    ).toBeInTheDocument();
  });

  it("renders the synthesis line below the events", () => {
    render(<FederalTriggerPanel context={SAMPLE_CONTEXT} />);
    expect(
      screen.getByText("Plan against triggers, not the calendar."),
    ).toBeInTheDocument();
  });

  it("singularizes weeks_until copy when exactly 1 week out", () => {
    const ctx: FederalTriggerContext = {
      events: [
        {
          date: "2026-04-22",
          label: "DOJ Schedule III rulemaking deadline",
          why: "COGS shifts on lab and compliance lines if the rule lands.",
          weeks_until: 1,
        },
      ],
      synthesis: "Plan against triggers, not the calendar.",
    };

    render(<FederalTriggerPanel context={ctx} />);
    expect(screen.getByText(/1 week out/)).toBeInTheDocument();
  });

  it("returns null when context is null", () => {
    const { container } = render(<FederalTriggerPanel context={null} />);
    expect(container.firstChild).toBeNull();
  });

  it("returns null when the events list is empty", () => {
    const { container } = render(
      <FederalTriggerPanel
        context={{ events: [], synthesis: "ignored" }}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("supports a print variant without the mint border", () => {
    render(<FederalTriggerPanel context={SAMPLE_CONTEXT} forPrint />);
    const section = screen.getByTestId("federal-trigger-panel");
    expect(section.className).not.toMatch(/mint-soft/);
  });
});
