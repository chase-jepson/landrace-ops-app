import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { CreateRoomForm } from "@/components/trivia/CreateRoomForm";

// Mock the Supabase client
vi.mock("@/lib/supabase-browser", () => ({
  createBrowserClient: vi.fn(() => ({
    auth: {
      getSession: vi.fn(async () => ({
        data: {
          session: {
            access_token: "test-token",
          },
        },
      })),
    },
  })),
}));

describe("CreateRoomForm", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("renders the two game options", () => {
    render(<CreateRoomForm onCreated={() => {}} />);
    expect(screen.getByText(/Cannabis Knowledge/i)).toBeInTheDocument();
    expect(screen.getByText(/Retail Operations/i)).toBeInTheDocument();
  });

  it("calls onCreated with the room code on successful submit", async () => {
    const onCreated = vi.fn();
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => ({
        id: "abc",
        code: "LAND-X1ZQ7K",
        game: "cannabis_knowledge",
        status: "lobby",
        team_assignment: "auto_balance",
        music_enabled: false,
        late_join_allowed: false,
        expires_at: "2026-05-30T00:00:00Z",
      }),
    }) as any;

    render(<CreateRoomForm onCreated={onCreated} />);
    fireEvent.click(screen.getByRole("button", { name: /Create room/i }));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("LAND-X1ZQ7K"));
  });

  it("shows an error if the API rejects", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ detail: "Server error" }),
    }) as any;
    render(<CreateRoomForm onCreated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Create room/i }));
    await waitFor(() =>
      expect(screen.getByText(/Could not create room/i)).toBeInTheDocument()
    );
  });

  it("shows session expired error on 401", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ detail: "Not authenticated" }),
    }) as any;
    render(<CreateRoomForm onCreated={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: /Create room/i }));
    await waitFor(() =>
      expect(screen.getByText(/Your session expired/i)).toBeInTheDocument()
    );
  });
});
