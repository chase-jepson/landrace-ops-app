// web-next/lib/operations-academy/org/actions/update-role.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { updateRoleAction } from "./update-role";

function makeFormData(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) v.forEach((entry) => fd.append(k, entry));
    else fd.append(k, v);
  }
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("updateRoleAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when role_id is missing", async () => {
    const result = await updateRoleAction(undefined, makeFormData({ name: "Manager" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.role_id).toBeDefined();
  });

  it("rejects when role does not belong to org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        return {};
      })
    });

    const result = await updateRoleAction(
      undefined,
      makeFormData({ role_id: "r-other-org", name: "New Name" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not found/i);
  });

  it("rejects when a provided course_id does not exist", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "r-1", slug: "manager", is_default: false }
            })
          };
        }
        if (table === "courses") {
          // Only one found, two requested
          return {
            select: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "c-1" }] })
          };
        }
        return {};
      })
    });

    const result = await updateRoleAction(
      undefined,
      makeFormData({ role_id: "r-1", course_ids: ["c-1", "c-bad"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/course/i);
  });

  it("renames a default role on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "r-1", slug: "manager", is_default: true }
            }),
            update: updateSpy
          };
        }
        return {};
      })
    });

    const result = await updateRoleAction(
      undefined,
      makeFormData({ role_id: "r-1", name: "Store Manager" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalled();
  });

  it("replaces required courses on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });
    const insertSpy = vi.fn().mockResolvedValue({ error: null });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "r-1", slug: "cashier", is_default: false }
            }),
            update: updateSpy
          };
        }
        if (table === "courses") {
          return {
            select: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "c-1" }, { id: "c-2" }] })
          };
        }
        if (table === "organization_role_required_courses") {
          return {
            delete: deleteSpy,
            insert: insertSpy
          };
        }
        return {};
      })
    });

    const result = await updateRoleAction(
      undefined,
      makeFormData({ role_id: "r-1", course_ids: ["c-1", "c-2"] })
    );
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
  });
});
