import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { OrgRoleWithRequiredCourses, OrgStore, SeatMath } from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/invite-member", () => ({
  inviteMemberAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const { InviteDialog } = await import("./invite-dialog");

const seats: SeatMath = {
  cap: 10,
  consumed: 3,
  available: 7,
  activeMembers: 2,
  deactivatedMembers: 1,
  pendingInvites: 0,
};

const noSeats: SeatMath = { ...seats, available: 0 };

const roles: OrgRoleWithRequiredCourses[] = [
  {
    id: "r-1",
    orgId: "org-1",
    slug: "budtender",
    name: "Budtender",
    isDefault: true,
    createdAt: "2025-01-01T00:00:00Z",
    requiredCourseIds: [],
  },
];

const stores: OrgStore[] = [
  { id: "s-1", orgId: "org-1", name: "Main St", createdAt: "2025-01-01T00:00:00Z" },
  { id: "s-2", orgId: "org-1", name: "Downtown", createdAt: "2025-01-01T00:00:00Z" },
];

function renderDialog({
  open = true,
  seatOverride = seats,
  onClose = vi.fn(),
} = {}) {
  return render(
    <InviteDialog
      open={open}
      onClose={onClose}
      seats={seatOverride}
      roles={roles}
      stores={stores}
    />
  );
}

describe("InviteDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("out-of-seats state renders buy CTA and hides the form", () => {
    renderDialog({ seatOverride: noSeats });
    expect(screen.getByText(/out of seats/i)).toBeDefined();
    expect(screen.getByRole("link", { name: /go to settings/i })).toBeDefined();
    expect(screen.queryByPlaceholderText(/member@example.com/i)).toBeNull();
  });

  it("form renders email input, role dropdown with Unassigned option, and store checkboxes", () => {
    renderDialog();
    expect(screen.getByPlaceholderText(/member@example.com/i)).toBeDefined();
    const roleSelect = screen.getByRole("combobox");
    expect(roleSelect).toBeDefined();
    expect(screen.getByRole("option", { name: "Unassigned" })).toBeDefined();
    expect(screen.getByRole("option", { name: "Budtender" })).toBeDefined();
    expect(screen.getByRole("checkbox", { name: "Main St" })).toBeDefined();
    expect(screen.getByRole("checkbox", { name: "Downtown" })).toBeDefined();
  });

  it("does not render when open=false", () => {
    renderDialog({ open: false });
    expect(screen.queryByPlaceholderText(/member@example.com/i)).toBeNull();
  });

  it("renders the seat-permanence note above the email field", () => {
    renderDialog();
    expect(screen.getByText(/once accepted, this seat is consumed permanently/i)).toBeDefined();
  });

  it("renders Send invite + Cancel buttons", () => {
    renderDialog();
    expect(screen.getByRole("button", { name: /send invite/i })).toBeDefined();
    expect(screen.getByRole("button", { name: /cancel/i })).toBeDefined();
  });
});
