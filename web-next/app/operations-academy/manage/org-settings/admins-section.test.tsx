import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import type { OrgMember } from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/promote-admin", () => ({
  promoteAdminAction: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/operations-academy/org/actions/demote-admin", () => ({
  demoteAdminAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn().mockReturnValue([undefined, vi.fn(), false]),
  };
});

const { AdminsSection } = await import("./admins-section");

const adminMember: OrgMember = {
  orgId: "org-1",
  userId: "user-admin",
  email: "admin@example.com",
  displayName: "Alice Admin",
  role: "admin",
  roleSlug: null,
  storeIds: [],
  joinedAt: "2025-01-01T00:00:00Z",
  acceptedInviteAt: null,
  deactivatedAt: null,
  status: "active",
};

const regularMember: OrgMember = {
  orgId: "org-1",
  userId: "user-member",
  email: "member@example.com",
  displayName: "Bob Member",
  role: "member",
  roleSlug: null,
  storeIds: [],
  joinedAt: "2025-01-01T00:00:00Z",
  acceptedInviteAt: null,
  deactivatedAt: null,
  status: "active",
};

describe("AdminsSection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders admin list", () => {
    render(
      <AdminsSection
        currentUserId="user-other"
        adminUserIds={["user-admin"]}
        members={[adminMember, regularMember]}
      />
    );
    expect(screen.getByText("Alice Admin")).toBeDefined();
    // Demote button present for non-self admin
    expect(screen.getByRole("button", { name: /demote/i })).toBeDefined();
  });

  it("demote button is hidden for self", () => {
    render(
      <AdminsSection
        currentUserId="user-admin"
        adminUserIds={["user-admin"]}
        members={[adminMember, regularMember]}
      />
    );
    // Self — no demote button
    expect(screen.queryByRole("button", { name: /demote/i })).toBeNull();
    // Shows (you) tag
    expect(screen.getByText("(you)")).toBeDefined();
  });

  it("promote button shows for non-admin members", () => {
    render(
      <AdminsSection
        currentUserId="user-admin"
        adminUserIds={["user-admin"]}
        members={[adminMember, regularMember]}
      />
    );
    expect(screen.getByRole("button", { name: /promote to admin/i })).toBeDefined();
  });
});
