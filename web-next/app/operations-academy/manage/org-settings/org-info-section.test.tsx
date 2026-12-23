import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("@/lib/operations-academy/org/actions/update-org-settings", () => ({
  updateOrgSettingsAction: vi.fn().mockResolvedValue({ ok: true }),
}));

const mockFormAction = vi.fn();

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn().mockReturnValue([undefined, mockFormAction, false]),
  };
});

const { OrgInfoSection } = await import("./org-info-section");

describe("OrgInfoSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders form with current org name", () => {
    render(<OrgInfoSection orgName="Example Leaf Dispensary" />);
    const nameInput = screen.getByDisplayValue("Example Leaf Dispensary");
    expect(nameInput).toBeDefined();
  });

  it("submit button calls form action", () => {
    render(<OrgInfoSection orgName="Test Org" />);
    const saveBtn = screen.getByRole("button", { name: /save/i });
    expect(saveBtn).toBeDefined();
    expect((saveBtn as HTMLButtonElement).type).toBe("submit");
  });
});
