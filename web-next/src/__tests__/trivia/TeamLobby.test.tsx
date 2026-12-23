import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { TeamLobby } from "@/components/trivia/TeamLobby";

describe("TeamLobby", () => {
  const baseProps = {
    teamId: "t1",
    initialName: "Team 1",
    initialAvatar: "🌿",
    captainName: "Chase",
    teammates: ["Chase", "Maria"],
    isCaptain: true,
    sessionToken: "tok-abc-def-ghi-jkl-mno-pqr-stu-vw1",
    onReady: vi.fn(),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    baseProps.onReady.mockClear();
  });

  it("disables editing for non-captains", () => {
    render(<TeamLobby {...baseProps} isCaptain={false} />);
    const nameInput = screen.getByLabelText(/Team name/i);
    expect(nameInput).toBeDisabled();
  });

  it("lets the captain edit name and mark ready", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        id: "t1",
        name: "Gorilla Glue",
        avatar: "🦍",
        is_ready: true,
      }),
    }) as any;
    render(<TeamLobby {...baseProps} />);
    fireEvent.change(screen.getByLabelText(/Team name/i), {
      target: { value: "Gorilla Glue" },
    });
    fireEvent.click(screen.getByRole("button", { name: /We&apos;re ready|We're ready|Were ready/i }));
    await waitFor(() => expect(baseProps.onReady).toHaveBeenCalledWith(true));
  });
});
