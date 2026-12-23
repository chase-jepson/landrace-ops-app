import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { OnboardingChecklist } from "./onboarding-checklist";

describe("OnboardingChecklist", () => {
  it("greets the org by name", () => {
    render(<OnboardingChecklist orgName="Greenleaf" seatCap={0} />);
    expect(screen.getByText(/welcome to greenleaf/i)).toBeDefined();
  });

  it("locks 'Invite' step when seat_cap is 0", () => {
    render(<OnboardingChecklist orgName="Greenleaf" seatCap={0} />);
    const inviteStep = screen.getByText(/invite your first member/i).closest("li");
    expect(inviteStep?.className).toMatch(/opacity-50|disabled|locked/);
  });

  it("unlocks 'Invite' step when seat_cap > 0", () => {
    render(<OnboardingChecklist orgName="Greenleaf" seatCap={10} />);
    const inviteStep = screen.getByText(/invite your first member/i).closest("li");
    expect(inviteStep?.className).not.toMatch(/opacity-50|disabled|locked/);
  });
});
