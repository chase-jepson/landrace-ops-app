import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import { ProgressPanel } from "@/components/compare/ProgressPanel";
import {
  computeEtaText,
  isTerminalStatus,
  progressPct,
  stepTextFromStatus,
  type RunSnapshot,
} from "@/lib/compare/progress";

function snap(partial: Partial<RunSnapshot> = {}): RunSnapshot {
  return {
    run_id: "r1",
    status: "reading",
    competitors_completed: 0,
    total_competitors: 10,
    step: null,
    eta_seconds: null,
    is_paid: false,
    report_url: null,
    ...partial,
  };
}

describe("progress helpers", () => {
  it("progressPct computes integer percent", () => {
    expect(progressPct(5, 10)).toBe(50);
  });

  it("progressPct clamps above 100", () => {
    expect(progressPct(100, 10)).toBe(100);
  });

  it("progressPct guards divide-by-zero when total=0", () => {
    expect(progressPct(0, 0)).toBe(0);
  });

  it("stepTextFromStatus renders 'Analyzing competitor N of T' when step=reading", () => {
    const s = snap({ step: "reading", competitors_completed: 6, total_competitors: 10 });
    expect(stepTextFromStatus(s)).toBe("Analyzing competitor 7 of 10…");
  });

  it("stepTextFromStatus falls back to status copy when step is null", () => {
    const s = snap({ step: null, status: "scoring" });
    expect(stepTextFromStatus(s)).toBe("Scoring the 8 dimensions…");
  });

  it("stepTextFromStatus uses granular reading copy even when step=null but status=reading", () => {
    const s = snap({ step: null, status: "reading", competitors_completed: 2, total_competitors: 10 });
    expect(stepTextFromStatus(s)).toBe("Analyzing competitor 3 of 10…");
  });

  it("computeEtaText returns 'About N minutes remaining' from a 2-sample window", () => {
    // 1 competitor in 10 seconds = 0.1/s -> 9 remaining / 0.1 = 90s -> ~2 minutes
    const out = computeEtaText(
      [
        { t: 1_000, completed: 0 },
        { t: 11_000, completed: 1 },
      ],
      10,
    );
    expect(out).toMatch(/About \d+ minute/);
  });

  it("computeEtaText returns fallback copy when samples are empty", () => {
    expect(computeEtaText([], 10)).toBe(
      "This job can take about 10 minutes to finish processing",
    );
  });

  it("computeEtaText says 'Less than a minute' when rate is fast enough", () => {
    // 10 competitors in 5 seconds = 2/s -> 1 remaining / 2 = 0.5s
    const out = computeEtaText(
      [
        { t: 1_000, completed: 10 },
        { t: 6_000, completed: 19 },
      ],
      20,
    );
    expect(out).toBe("Less than a minute remaining");
  });

  it("isTerminalStatus returns true for completed/failed/refunded only", () => {
    expect(isTerminalStatus("completed")).toBe(true);
    expect(isTerminalStatus("failed")).toBe(true);
    expect(isTerminalStatus("refunded")).toBe(true);
    expect(isTerminalStatus("reading")).toBe(false);
    expect(isTerminalStatus("pending")).toBe(false);
    expect(isTerminalStatus("paid")).toBe(false);
    expect(isTerminalStatus("scoring")).toBe(false);
  });
});

describe("ProgressPanel", () => {
  it("renders step text, progressbar role, and aria-valuenow", () => {
    render(
      <ProgressPanel stepText="Analyzing competitor 5 of 20…" completed={5} total={20} etaText="About 2 minutes remaining" />,
    );
    expect(screen.getByText("Analyzing competitor 5 of 20…")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "25");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
  });

  it("sets progress bar fill width style to the computed pct", () => {
    const { container } = render(
      <ProgressPanel stepText="x" completed={5} total={20} etaText="x" />,
    );
    const fill = container.querySelector('[role="progressbar"] > div') as HTMLDivElement | null;
    expect(fill).not.toBeNull();
    expect(fill?.getAttribute("style")).toContain("width: 25%");
  });

  it("clamps width to 100% when completed >= total (no overshoot)", () => {
    const { container } = render(
      <ProgressPanel stepText="x" completed={25} total={20} etaText="x" />,
    );
    const fill = container.querySelector('[role="progressbar"] > div') as HTMLDivElement | null;
    expect(fill?.getAttribute("style")).toContain("width: 100%");
  });

  it("uses role='status' on the step text for screen-reader announcements", () => {
    // Plan 33-A11y M-5: aria-live moved from <section> to the inner step
    // text via role="status". Avoids double announcement when both the
    // section and the live region nest. The progressbar's value updates
    // are announced separately by AT.
    const { container } = render(
      <ProgressPanel stepText="x" completed={0} total={20} etaText="x" />,
    );
    const status = container.querySelector('[role="status"]');
    expect(status).not.toBeNull();
  });
});
