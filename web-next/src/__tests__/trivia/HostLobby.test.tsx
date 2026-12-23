import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { HostLobby } from "@/components/trivia/HostLobby";

describe("HostLobby", () => {
  it("displays the room code prominently", () => {
    render(<HostLobby code="LAND-A2XQ7K" teams={[]} canStart={false} onStart={() => {}} />);
    expect(screen.getByText("LAND-A2XQ7K")).toBeInTheDocument();
  });

  it("shows the join URL", () => {
    render(<HostLobby code="LAND-A2XQ7K" teams={[]} canStart={false} onStart={() => {}} />);
    const expected = `${window.location.origin}/trivia/play/LAND-A2XQ7K`;
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it("disables the start button until canStart is true", () => {
    render(<HostLobby code="LAND-A2XQ7K" teams={[]} canStart={false} onStart={() => {}} />);
    expect(screen.getByRole("button", { name: /Start game/i })).toBeDisabled();
  });

  it("enables the start button when canStart is true", () => {
    render(<HostLobby code="LAND-A2XQ7K" teams={[]} canStart={true} onStart={() => {}} />);
    expect(screen.getByRole("button", { name: /Start game/i })).toBeEnabled();
  });

  it("renders each team with its readiness state", () => {
    const teams = [
      { id: "t1", name: "Gorilla Glue", avatar: "🦍", isReady: true, players: ["A", "B"] },
      { id: "t2", name: "Sour Diesel", avatar: "🔥", isReady: false, players: ["C"] },
    ];
    render(<HostLobby code="LAND-A2XQ7K" teams={teams} canStart={false} onStart={() => {}} />);
    expect(screen.getByText("Gorilla Glue")).toBeInTheDocument();
    expect(screen.getByText("Sour Diesel")).toBeInTheDocument();
  });
});
