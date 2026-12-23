import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { HostControlBar } from "@/components/trivia/HostControlBar";

describe("HostControlBar", () => {
  const baseProps = {
    code: "LAND-A2XQ7K",
    onAdvance: vi.fn(),
    onReveal: vi.fn(),
    onSkip: vi.fn(),
    onReplay: vi.fn(),
    onPause: vi.fn(),
    onEnd: vi.fn(),
    musicEnabled: false,
    onToggleMusic: vi.fn(),
  };

  it("renders all six action buttons", () => {
    render(<HostControlBar {...baseProps} />);
    ["Reveal", "Advance", "Skip", "Replay", "Pause", "End game"].forEach((label) => {
      expect(screen.getByRole("button", { name: new RegExp(label, "i") })).toBeInTheDocument();
    });
  });

  it("invokes the right callback when a button is clicked", () => {
    render(<HostControlBar {...baseProps} />);
    fireEvent.click(screen.getByRole("button", { name: /Reveal/i }));
    expect(baseProps.onReveal).toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /Advance/i }));
    expect(baseProps.onAdvance).toHaveBeenCalled();
  });
});
