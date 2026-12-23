import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CaptainPhoneView } from "@/components/trivia/CaptainPhoneView";

describe("CaptainPhoneView", () => {
  const baseProps = {
    code: "LAND-A2XQ7K",
    sessionToken: "tok-abc-def-ghi-jkl-mno-pqr-stu-vw1",
    question: { ordinal: 3, round: 1, options: ["A", "B", "C", "D"], stem: "Stem" },
    tally: { "0": 1, "1": 3 },
    timerSecondsLeft: 20,
  };

  it("renders four answer buttons with letters", () => {
    render(<CaptainPhoneView {...baseProps} />);
    ["A", "B", "C", "D"].forEach((l) => {
      expect(screen.getByText(l)).toBeInTheDocument();
    });
  });

  it("shows the suggest tally next to each option", () => {
    render(<CaptainPhoneView {...baseProps} />);
    expect(screen.getByText(/3 suggest/i)).toBeInTheDocument();
  });

  it("calls the lock-in endpoint when the captain confirms", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ is_correct: true, points_awarded: 100 }),
    }) as any;
    render(<CaptainPhoneView {...baseProps} />);
    fireEvent.click(screen.getByText("B"));
    fireEvent.click(screen.getByRole("button", { name: /Lock in/i }));
    await waitFor(() => {
      const calls = (global.fetch as any).mock.calls;
      expect(calls[0][0]).toContain("/lock-in");
      const body = JSON.parse(calls[0][1].body);
      expect(body.chosen_index).toBe(1);
    });
  });
});
