import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MembersTable } from "./members-table";
import type {
  OrgMember,
  OrgInvite,
  OrgRoleWithRequiredCourses,
  OrgStore,
  SeatMath,
  MemberRequiredProgress,
} from "@/lib/operations-academy/org/types";

// Mock child dialogs so this test file only tests MembersTable logic
vi.mock("./invite-dialog", () => ({
  InviteDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="invite-dialog" /> : null,
}));
vi.mock("./member-detail-drawer", () => ({
  MemberDetailDrawer: ({ open, member }: { open: boolean; member: OrgMember }) =>
    open ? <div data-testid="member-drawer" data-member-id={member.userId} /> : null,
}));
vi.mock("./cancel-invite-dialog", () => ({
  CancelInviteDialog: ({ open, invite }: { open: boolean; invite: OrgInvite }) =>
    open ? <div data-testid="cancel-invite-dialog" data-invite-id={invite.id} /> : null,
}));

const org = { id: "org-1", name: "Test Org", seatCap: 10, overdueDays: 30 };

const seats: SeatMath = {
  cap: 10,
  consumed: 3,
  available: 7,
  activeMembers: 2,
  deactivatedMembers: 1,
  pendingInvites: 0,
};

const noSeats: SeatMath = { ...seats, cap: 3, consumed: 3, available: 0 };

function makeMember(overrides: Partial<OrgMember> = {}): OrgMember {
  return {
    orgId: "org-1",
    userId: `user-${Math.random()}`,
    email: "alice@example.com",
    displayName: "Alice",
    role: "member",
    roleSlug: "budtender",
    storeIds: ["store-1"],
    joinedAt: "2025-01-01T00:00:00Z",
    acceptedInviteAt: "2025-01-02T00:00:00Z",
    deactivatedAt: null,
    status: "active",
    ...overrides,
  };
}

function makeInvite(overrides: Partial<OrgInvite> = {}): OrgInvite {
  return {
    id: `inv-${Math.random()}`,
    orgId: "org-1",
    email: "bob@example.com",
    invitedBy: null,
    roleSlug: null,
    storeIds: [],
    expiresAt: "2099-01-01T00:00:00Z",
    acceptedAt: null,
    createdAt: "2025-01-01T00:00:00Z",
    status: "pending",
    ...overrides,
  };
}

function makeProgress(userId: string, overrides: Partial<MemberRequiredProgress> = {}): MemberRequiredProgress {
  return {
    userId,
    roleSlug: null,
    totalRequired: 0,
    totalCompleted: 0,
    pctComplete: 0,
    isOverdue: false,
    ...overrides,
  };
}

const roles: OrgRoleWithRequiredCourses[] = [
  { id: "r-1", orgId: "org-1", slug: "budtender", name: "Budtender", isDefault: true, createdAt: "2025-01-01T00:00:00Z", requiredCourseIds: [] },
  { id: "r-2", orgId: "org-1", slug: "manager", name: "Manager", isDefault: false, createdAt: "2025-01-01T00:00:00Z", requiredCourseIds: [] },
];

const stores: OrgStore[] = [
  { id: "store-1", orgId: "org-1", name: "Main St", createdAt: "2025-01-01T00:00:00Z" },
];

function renderTable({
  members = [] as OrgMember[],
  invites = [] as OrgInvite[],
  progress = [] as MemberRequiredProgress[],
  seatOverride = seats,
} = {}) {
  return render(
    <MembersTable
      org={org}
      seats={seatOverride}
      members={members}
      invites={invites}
      roles={roles}
      stores={stores}
      progress={progress}
    />
  );
}

describe("MembersTable", () => {
  it("renders both active and deactivated members in the same list", () => {
    const activeUser = makeMember({ userId: "u-active", email: "active@example.com", displayName: "Active User", deactivatedAt: null, status: "active" });
    const deactivatedUser = makeMember({ userId: "u-deact", email: "deact@example.com", displayName: "Deact User", deactivatedAt: "2025-03-01T00:00:00Z", status: "deactivated" });

    renderTable({ members: [activeUser, deactivatedUser], progress: [makeProgress("u-active"), makeProgress("u-deact")] });

    expect(screen.getByText("Active User")).toBeDefined();
    expect(screen.getByText("Deact User")).toBeDefined();
  });

  it("renders pending invites alongside members; accepted invites are not duplicated", () => {
    const member = makeMember({ userId: "u-member", email: "member@example.com", displayName: "Member" });
    const invite = makeInvite({ email: "pending@example.com", status: "pending" });
    const acceptedInvite = makeInvite({ email: "accepted@example.com", status: "accepted" });

    renderTable({
      members: [member],
      invites: [invite, acceptedInvite],
      progress: [makeProgress("u-member")],
    });

    expect(screen.getByText("Member")).toBeDefined();
    expect(screen.getByText("pending@example.com")).toBeDefined();
    // Accepted invites are not shown as rows (they become members).
    expect(screen.queryByText("accepted@example.com")).toBeNull();
  });

  it("flags overdue members with an Overdue badge inline", () => {
    const overdueUser = makeMember({ userId: "u-over", email: "over@example.com", displayName: "Overdue User" });

    renderTable({
      members: [overdueUser],
      progress: [makeProgress("u-over", { isOverdue: true })],
    });

    expect(screen.getByText("Overdue User")).toBeDefined();
    expect(screen.getByText("Overdue")).toBeDefined();
  });

  it("clicking 'Cancel invite' in the kebab on a pending invite row opens the cancel dialog with that invite's id", () => {
    const invite = makeInvite({ id: "inv-cancel-1", email: "tocancel@example.com", status: "pending" });

    renderTable({ invites: [invite] });

    fireEvent.click(screen.getByRole("button", { name: "Invite actions" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel invite" }));

    const dialog = screen.getByTestId("cancel-invite-dialog");
    expect(dialog.getAttribute("data-invite-id")).toBe("inv-cancel-1");
  });

  it("sort by role groups members with the same role together", () => {
    const m1 = makeMember({ userId: "u1", displayName: "Charlie", roleSlug: "manager" });
    const m2 = makeMember({ userId: "u2", displayName: "Alice", roleSlug: "budtender" });
    const m3 = makeMember({ userId: "u3", displayName: "Bob", roleSlug: "budtender" });

    renderTable({
      members: [m1, m2, m3],
      progress: [makeProgress("u1"), makeProgress("u2"), makeProgress("u3")],
    });

    // Sort by role ascending
    fireEvent.click(screen.getByRole("button", { name: "Role" }));

    const rows = screen.getAllByTestId("member-row");
    // budtender rows (Alice, Bob) should appear before manager row (Charlie)
    expect(rows[0].textContent).toMatch(/Alice|Bob/);
    expect(rows[1].textContent).toMatch(/Alice|Bob/);
    expect(rows[2].textContent).toMatch(/Charlie/);
  });

  it("clicking a member row opens the drawer with that member's id", () => {
    const member = makeMember({ userId: "u-click", email: "click@example.com", displayName: "Click Me" });
    renderTable({ members: [member], progress: [makeProgress("u-click")] });

    const row = screen.getByTestId("member-row");
    fireEvent.click(row);

    const drawer = screen.getByTestId("member-drawer");
    expect(drawer.getAttribute("data-member-id")).toBe("u-click");
  });

  it("'Invite member' button is disabled when seats.available is 0", () => {
    renderTable({ seatOverride: noSeats });

    const inviteBtn = screen.getByRole("button", { name: "Invite member" });
    expect(inviteBtn.hasAttribute("disabled")).toBe(true);
  });

  it("shows seat counter as 'consumed / cap seats consumed'", () => {
    renderTable({ seatOverride: seats });
    expect(screen.getByText("3 / 10 seats consumed")).toBeDefined();
  });

  // Issue #27 (#4): cross-member typeahead.
  describe("search filter", () => {
    it("filters by display name substring (case-insensitive)", () => {
      const m1 = makeMember({ userId: "u1", displayName: "Alice", email: "alice@example.com" });
      const m2 = makeMember({ userId: "u2", displayName: "Bob", email: "bob@example.com" });
      renderTable({ members: [m1, m2], progress: [makeProgress("u1"), makeProgress("u2")] });

      const input = screen.getByLabelText("Search members by name, email, or role");
      fireEvent.change(input, { target: { value: "ali" } });

      expect(screen.getByText("Alice")).toBeDefined();
      expect(screen.queryByText("Bob")).toBeNull();
    });

    it("filters by email substring", () => {
      const m1 = makeMember({ userId: "u1", displayName: "Alice", email: "alice@dispensary.com" });
      const m2 = makeMember({ userId: "u2", displayName: "Bob", email: "bob@other.com" });
      renderTable({ members: [m1, m2], progress: [makeProgress("u1"), makeProgress("u2")] });

      const input = screen.getByLabelText("Search members by name, email, or role");
      fireEvent.change(input, { target: { value: "dispensary" } });

      expect(screen.getByText("Alice")).toBeDefined();
      expect(screen.queryByText("Bob")).toBeNull();
    });

    it("filters by role name", () => {
      const m1 = makeMember({ userId: "u1", displayName: "Alice", roleSlug: "manager" });
      const m2 = makeMember({ userId: "u2", displayName: "Bob", roleSlug: "budtender" });
      renderTable({ members: [m1, m2], progress: [makeProgress("u1"), makeProgress("u2")] });

      const input = screen.getByLabelText("Search members by name, email, or role");
      fireEvent.change(input, { target: { value: "manager" } });

      expect(screen.getByText("Alice")).toBeDefined();
      expect(screen.queryByText("Bob")).toBeNull();
    });

    it("shows the no-matches empty state when nothing matches", () => {
      const m1 = makeMember({ userId: "u1", displayName: "Alice" });
      renderTable({ members: [m1], progress: [makeProgress("u1")] });

      const input = screen.getByLabelText("Search members by name, email, or role");
      fireEvent.change(input, { target: { value: "zzz" } });

      expect(screen.getByText(/No matches for "zzz"\./)).toBeDefined();
    });

    it("clear button resets the filter", () => {
      const m1 = makeMember({ userId: "u1", displayName: "Alice", email: "alice@example.com" });
      const m2 = makeMember({ userId: "u2", displayName: "Bob", email: "bob@example.com" });
      renderTable({ members: [m1, m2], progress: [makeProgress("u1"), makeProgress("u2")] });

      const input = screen.getByLabelText("Search members by name, email, or role");
      fireEvent.change(input, { target: { value: "ali" } });
      expect(screen.queryByText("Bob")).toBeNull();

      fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
      expect(screen.getByText("Alice")).toBeDefined();
      expect(screen.getByText("Bob")).toBeDefined();
    });
  });
});
