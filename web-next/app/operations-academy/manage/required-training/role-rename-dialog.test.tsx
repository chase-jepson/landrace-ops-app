import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";

vi.mock("@/lib/operations-academy/org/actions/update-role", () => ({
  updateRoleAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const { RoleRenameDialog } = await import("./role-rename-dialog");

const role: OrgRoleWithRequiredCourses = {
  id: "r-1",
  orgId: "org-1",
  slug: "budtender",
  name: "Budtender",
  isDefault: false,
  createdAt: "2025-01-01T00:00:00Z",
  requiredCourseIds: [],
};

describe("RoleRenameDialog", () => {
  it("renders form with current name pre-filled", () => {
    render(<RoleRenameDialog open={true} onClose={vi.fn()} role={role} />);
    const nameInput = screen.getByDisplayValue("Budtender");
    expect(nameInput).toBeDefined();
    expect((nameInput as HTMLInputElement).name).toBe("name");
  });

  it("includes hidden role_id and Save button", () => {
    render(<RoleRenameDialog open={true} onClose={vi.fn()} role={role} />);
    const hiddenInput = document.querySelector('input[name="role_id"]') as HTMLInputElement | null;
    expect(hiddenInput).toBeDefined();
    expect(hiddenInput?.value).toBe("r-1");
    expect(screen.getByRole("button", { name: /save/i })).toBeDefined();
  });
});
