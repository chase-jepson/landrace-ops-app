import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type {
  OrgMember,
  OrgRoleWithRequiredCourses,
  OrgStore,
  ActionResult,
} from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/update-member", () => ({
  updateMemberAction: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/operations-academy/org/actions/deactivate-member", () => ({
  deactivateMemberAction: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/operations-academy/org/actions/reactivate-member", () => ({
  reactivateMemberAction: vi.fn().mockResolvedValue({ ok: true }),
}));

const mockSaveAction = vi.fn();
const mockDeactivateAction = vi.fn();
const mockReactivateAction = vi.fn();

// Control useActionState per test via a sequence
let useActionStateCallCount = 0;
const useActionStateMocks: Array<[ActionResult | undefined, typeof mockSaveAction, boolean]> = [];

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useActionState: vi.fn().mockImplementation(() => {
      const idx = useActionStateCallCount++;
      return useActionStateMocks[idx] ?? [undefined, vi.fn(), false];
    }),
    useState: actual.useState,
  };
});

const { MemberDetailDrawer } = await import("./member-detail-drawer");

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
  {
    id: "r-2",
    orgId: "org-1",
    slug: "manager",
    name: "Manager",
    isDefault: false,
    createdAt: "2025-01-01T00:00:00Z",
    requiredCourseIds: [],
  },
];

const stores: OrgStore[] = [
  { id: "s-1", orgId: "org-1", name: "Main St", createdAt: "2025-01-01T00:00:00Z" },
];

function makeMember(overrides: Partial<OrgMember> = {}): OrgMember {
  return {
    orgId: "org-1",
    userId: "u-1",
    email: "alice@example.com",
    displayName: "Alice",
    role: "member",
    roleSlug: "budtender",
    storeIds: ["s-1"],
    joinedAt: "2025-01-01T00:00:00Z",
    acceptedInviteAt: "2025-01-02T00:00:00Z",
    deactivatedAt: null,
    status: "active",
    ...overrides,
  };
}

function renderDrawer(member: OrgMember) {
  useActionStateCallCount = 0;
  // 3 useActionState calls: save, deactivate, reactivate
  useActionStateMocks[0] = [undefined, mockSaveAction, false];
  useActionStateMocks[1] = [undefined, mockDeactivateAction, false];
  useActionStateMocks[2] = [undefined, mockReactivateAction, false];

  return render(
    <MemberDetailDrawer
      open={true}
      onClose={vi.fn()}
      member={member}
      progress={null}
      roles={roles}
      stores={stores}
    />
  );
}

describe("MemberDetailDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useActionStateCallCount = 0;
  });

  it("role dropdown lists org roles and Unassigned option", () => {
    renderDrawer(makeMember());
    const selects = screen.getAllByRole("combobox");
    // The first combobox is the role select
    const roleSelect = selects[0];
    expect(roleSelect).toBeDefined();
    expect(screen.getByRole("option", { name: "Unassigned" })).toBeDefined();
    expect(screen.getByRole("option", { name: "Budtender" })).toBeDefined();
    expect(screen.getByRole("option", { name: "Manager" })).toBeDefined();
  });

  it("shows Deactivate button for active members", () => {
    renderDrawer(makeMember({ deactivatedAt: null, status: "active" }));
    expect(screen.getByRole("button", { name: /deactivate member/i })).toBeDefined();
    expect(screen.queryByRole("button", { name: /reactivate member/i })).toBeNull();
  });

  it("shows Reactivate button for deactivated members, hides Deactivate", () => {
    renderDrawer(
      makeMember({ deactivatedAt: "2025-03-01T00:00:00Z", status: "deactivated" })
    );
    expect(screen.getByRole("button", { name: /reactivate member/i })).toBeDefined();
    expect(screen.queryByRole("button", { name: /deactivate member/i })).toBeNull();
  });

  it("clicking Deactivate opens confirmation modal with the expected warning text", () => {
    renderDrawer(makeMember({ displayName: "Alice" }));
    fireEvent.click(screen.getByRole("button", { name: /deactivate member/i }));
    expect(
      screen.getByText(/deactivation does not free this seat/i)
    ).toBeDefined();
  });

  it("Save button is rendered and has a user_id hidden input matching the member", () => {
    renderDrawer(makeMember({ userId: "u-999" }));
    expect(screen.getByRole("button", { name: /^save$/i })).toBeDefined();
    // The hidden input carries the user_id
    const hiddenInputs = document.querySelectorAll("input[name='user_id']");
    const values = Array.from(hiddenInputs).map((el) => (el as HTMLInputElement).value);
    expect(values).toContain("u-999");
  });
});
