import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { JoinForm } from "@/components/trivia/JoinForm";

describe("JoinForm", () => {
  it("disables submit when name is empty", () => {
    render(<JoinForm code="LAND-A2XQ7K" onJoined={() => {}} />);
    expect(screen.getByRole("button", { name: /Join/i })).toBeDisabled();
  });

  it("submits the join request with the entered name", async () => {
    const onJoined = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        player_id: "p1",
        session_token: "tok-abc-def-ghi-jkl-mno-pqr-stu-vw1",
        room: { code: "LAND-A2XQ7K", game: "cannabis_knowledge", status: "lobby" },
      }),
    }) as any;

    render(<JoinForm code="LAND-A2XQ7K" onJoined={onJoined} />);
    fireEvent.change(screen.getByLabelText(/Your name/i), { target: { value: "Chase" } });
    fireEvent.click(screen.getByRole("button", { name: /Join/i }));

    await waitFor(() => expect(onJoined).toHaveBeenCalled());
    const call = onJoined.mock.calls[0][0];
    expect(call.player_id).toBe("p1");
  });

  it("shows an error when the room is not found", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ detail: "Room not found" }),
    }) as any;
    render(<JoinForm code="LAND-NOPE" onJoined={() => {}} />);
    fireEvent.change(screen.getByLabelText(/Your name/i), { target: { value: "X" } });
    fireEvent.click(screen.getByRole("button", { name: /Join/i }));
    await waitFor(() =>
      expect(screen.getByText(/Room not found/i)).toBeInTheDocument()
    );
  });
});
