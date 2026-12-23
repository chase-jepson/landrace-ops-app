import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CourseWithStats } from "@/lib/training/types";

vi.mock("@/lib/operations-academy/org/actions/create-role", () => ({
  createRoleAction: vi.fn().mockResolvedValue({ ok: true }),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

const { RoleCreateDialog } = await import("./role-create-dialog");

const courses: CourseWithStats[] = [
  {
    id: "c-1",
    slug: "intro",
    title: "Intro to Cannabis",
    type: "core",
    roleSlug: null,
    isPrerequisite: true,
    description: "Intro course",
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
    description: "Compliance course",
    longDescription: null,
    outcomes: [],
    curriculumAreas: [],
    order: 2,
    lessonCount: 2,
    totalMinutes: 20,
    totalQuestions: 5,
  },
];

describe("RoleCreateDialog", () => {
  it("renders form with name field and course checkboxes (no slug)", () => {
    render(<RoleCreateDialog open={true} onClose={vi.fn()} courses={courses} />);
    expect(screen.getByRole("textbox", { name: /role name/i })).toBeDefined();
    // Slug field has been removed; the slug is auto-derived in the action.
    expect(screen.queryByRole("textbox", { name: /slug/i })).toBeNull();
    expect(screen.getByLabelText("Intro to Cannabis")).toBeDefined();
    expect(screen.getByLabelText("Compliance Basics")).toBeDefined();
  });

  it("has a Save button and course_ids checkboxes with correct values", () => {
    render(<RoleCreateDialog open={true} onClose={vi.fn()} courses={courses} />);
    expect(screen.getByRole("button", { name: /save/i })).toBeDefined();
    const checkboxes = document.querySelectorAll('input[name="course_ids"]');
    expect(checkboxes.length).toBe(2);
    const values = Array.from(checkboxes).map((cb) => (cb as HTMLInputElement).value);
    expect(values).toContain("c-1");
    expect(values).toContain("c-2");
  });
});
