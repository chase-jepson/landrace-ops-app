import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";
import type { CourseWithStats } from "@/lib/training/types";

vi.mock("@/lib/operations-academy/org/actions/update-role", () => ({
  updateRoleAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("@/components/ui/toast", () => ({
  toast: { error: vi.fn() },
}));

// Stub dialog sub-components to avoid complex Radix Portal rendering
vi.mock("./role-rename-dialog", () => ({
  RoleRenameDialog: () => null,
}));
vi.mock("./role-delete-dialog", () => ({
  RoleDeleteDialog: () => null,
}));
vi.mock("./role-create-dialog", () => ({
  RoleCreateDialog: () => null,
}));

// Stub Popover so it renders children inline (Radix Portal doesn't work in jsdom)
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  PopoverTrigger: ({ children, asChild }: { children: React.ReactNode; asChild?: boolean }) => {
    if (asChild && React.isValidElement(children)) return children;
    return <>{children}</>;
  },
  PopoverContent: ({ children }: { children: React.ReactNode }) => <div data-testid="popover-content">{children}</div>,
}));

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children, asChild }: { children: React.ReactNode; asChild?: boolean }) => {
    if (asChild && React.isValidElement(children)) return children;
    return <>{children}</>;
  },
  TooltipContent: ({ children }: { children: React.ReactNode }) => <span data-testid="tooltip-content">{children}</span>,
}));

import React from "react";
import { updateRoleAction } from "@/lib/operations-academy/org/actions/update-role";

const { RolesMatrix } = await import("./roles-matrix");

const roles: OrgRoleWithRequiredCourses[] = [
  {
    id: "r-1",
    orgId: "org-1",
    slug: "budtender",
    name: "Budtender",
    isDefault: true,
    createdAt: "2025-01-01T00:00:00Z",
    requiredCourseIds: ["c-1"],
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

const courses: CourseWithStats[] = [
  {
    id: "c-1",
    slug: "intro",
    title: "Intro to Cannabis",
    type: "core",
    roleSlug: null,
    isPrerequisite: true,
    description: "Intro",
    longDescription: null,
    outcomes: [],
    curriculumAreas: [],
    order: 1,
    lessonCount: 3,
    totalMinutes: 30,
    totalQuestions: 10,
  },
  {
    id: "c-2",
    slug: "compliance",
    title: "Compliance Basics",
    type: "core",
    roleSlug: null,
    isPrerequisite: false,
    description: "Compliance",
    longDescription: null,
    outcomes: [],
    curriculumAreas: [],
    order: 2,
    lessonCount: 2,
    totalMinutes: 20,
    totalQuestions: 5,
  },
];

const org = { id: "org-1", name: "Test Org" };

describe("RolesMatrix", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(updateRoleAction).mockResolvedValue({ ok: true });
  });

  it("renders one row per role; each row shows the role name (no slug)", () => {
    render(
      <RolesMatrix
        org={org}
        roles={roles}
        courses={courses}
        rolesHeldCounts={{}}
      />
    );

    // Role names are visible
    expect(screen.getByText("Budtender")).toBeDefined();
    expect(screen.getByText("Manager")).toBeDefined();

    // Slugs should NOT be rendered
    expect(screen.queryByText("budtender")).toBeNull();
    expect(screen.queryByText("manager")).toBeNull();
  });

  it("renders checkboxes pre-checked according to requiredCourseIds", () => {
    render(
      <RolesMatrix
        org={org}
        roles={roles}
        courses={courses}
        rolesHeldCounts={{}}
      />
    );

    // Budtender requires c-1 (Intro to Cannabis) but not c-2
    const budtenderIntroCheckbox = screen.getByLabelText("Budtender requires Intro to Cannabis") as HTMLInputElement;
    const budtenderComplianceCheckbox = screen.getByLabelText("Budtender requires Compliance Basics") as HTMLInputElement;
    expect(budtenderIntroCheckbox.checked).toBe(true);
    expect(budtenderComplianceCheckbox.checked).toBe(false);

    // Manager has no required courses
    const managerIntroCheckbox = screen.getByLabelText("Manager requires Intro to Cannabis") as HTMLInputElement;
    expect(managerIntroCheckbox.checked).toBe(false);
  });

  it("toggling a checkbox calls updateRoleAction with the updated course_ids", async () => {
    render(
      <RolesMatrix
        org={org}
        roles={roles}
        courses={courses}
        rolesHeldCounts={{}}
      />
    );

    // Toggle Budtender's Compliance checkbox (currently unchecked)
    const checkbox = screen.getByLabelText("Budtender requires Compliance Basics");
    fireEvent.click(checkbox);

    await waitFor(() => {
      expect(updateRoleAction).toHaveBeenCalledOnce();
    });

    const [, calledFd] = vi.mocked(updateRoleAction).mock.calls[0];
    const fd = calledFd as FormData;
    expect(fd.get("role_id")).toBe("r-1");
    const courseIds = fd.getAll("course_ids");
    // Should now include both c-1 (existing) and c-2 (just added)
    expect(courseIds).toContain("c-1");
    expect(courseIds).toContain("c-2");
  });

  it("shows Delete as disabled with tooltip text when role is held by users", () => {
    render(
      <RolesMatrix
        org={org}
        roles={roles}
        courses={courses}
        rolesHeldCounts={{ "r-1": 2 }}
      />
    );

    // Budtender is held by 2 users — its Delete button should be disabled
    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    const disabledDelete = deleteButtons.find(
      (btn) => (btn as HTMLButtonElement).disabled
    );
    expect(disabledDelete).toBeDefined();

    // Tooltip should be rendered with the correct text
    const tooltip = screen.getByTestId("tooltip-content");
    expect(tooltip.textContent).toContain("Roles cannot be deleted when assigned to a user.");
  });

  it("shows Delete as enabled when role is not held by any user", () => {
    render(
      <RolesMatrix
        org={org}
        roles={roles}
        courses={courses}
        rolesHeldCounts={{ "r-1": 0, "r-2": 0 }}
      />
    );

    // All Delete buttons should be enabled (not disabled)
    const deleteButtons = screen.getAllByRole("button", { name: /delete/i });
    const disabledDelete = deleteButtons.find(
      (btn) => (btn as HTMLButtonElement).disabled
    );
    expect(disabledDelete).toBeUndefined();
  });
});
