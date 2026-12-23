import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import type { SeatMath } from "@/lib/operations-academy/org/types";
import { SeatsSection } from "./seats-section";

const seats: SeatMath = {
  cap: 20,
  consumed: 8,
  available: 12,
  activeMembers: 7,
  deactivatedMembers: 1,
  pendingInvites: 0,
};

describe("SeatsSection", () => {
  it("renders current seat counts", () => {
    render(<SeatsSection seats={seats} paymentsEnabled={false} />);
    expect(screen.getByText("20")).toBeDefined(); // cap
    expect(screen.getByText("8")).toBeDefined();  // consumed
    expect(screen.getByText("12")).toBeDefined(); // available
  });

  it("renders no contact paragraph when payments_enabled is false", () => {
    render(<SeatsSection seats={seats} paymentsEnabled={false} />);
    expect(screen.queryByText(/contact us/i)).toBeNull();
  });

  it("renders seat-permanence warning when payments_enabled is true", () => {
    render(<SeatsSection seats={seats} paymentsEnabled={true} />);
    expect(screen.getByText(/permanent and non-refundable/i)).toBeDefined();
  });
});
