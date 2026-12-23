import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TeammatePhoneView } from "@/components/trivia/TeammatePhoneView";

describe("TeammatePhoneView", () => {
  const props = {
    code: "LAND-A2XQ7K",
    sessionToken: "tok-abc-def-ghi-jkl-mno-pqr-stu-vw1",
    teamName: "Gorilla Glue",
    teamAvatar: "G",
    captainName: "Devon",
    ordinal: 3,
    timerSecondsLeft: 20,
  };

  it("does not show the question text", () => {
    render(<TeammatePhoneView {...props} />);
    expect(screen.queryByText(/stem/i)).not.toBeInTheDocument();
  });

  it("posts a suggestion when a letter is tapped", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ tally: {} }),
    }) as any;
    render(<TeammatePhoneView {...props} />);
    fireEvent.click(screen.getByText("C"));
    await waitFor(() => {
      const calls = (global.fetch as any).mock.calls;
      expect(calls[0][0]).toContain("/suggest");
      const body = JSON.parse(calls[0][1].body);
      expect(body.chosen_index).toBe(2);
    });
  });
});
