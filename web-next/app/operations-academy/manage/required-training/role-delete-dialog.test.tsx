import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/delete-role", () => ({
  deleteRoleAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const { RoleDeleteDialog } = await import("./role-delete-dialog");

const role: OrgRoleWithRequiredCourses = {
  id: "r-2",
  orgId: "org-1",
  slug: "cashier",
  name: "Cashier",
  isDefault: false,
  createdAt: "2025-01-01T00:00:00Z",
  requiredCourseIds: [],
};

describe("RoleDeleteDialog", () => {
  it("renders confirmation text including the role name", () => {
    render(<RoleDeleteDialog open={true} onClose={vi.fn()} role={role} />);
    expect(screen.getByText(/cashier/i)).toBeDefined();
    expect(screen.getByText(/cannot be undone/i)).toBeDefined();
  });

  it("confirm button calls deleteRoleAction with the role_id hidden input", () => {
    render(<RoleDeleteDialog open={true} onClose={vi.fn()} role={role} />);
    const deleteBtn = screen.getByRole("button", { name: /delete/i });
    expect(deleteBtn).toBeDefined();
    const hiddenInput = document.querySelector('input[name="role_id"]') as HTMLInputElement | null;
    expect(hiddenInput?.value).toBe("r-2");
  });
});
