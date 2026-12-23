// web-next/lib/operations-academy/org/actions/delete-role.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { deleteRoleAction } from "./delete-role";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

/** Build a members-table mock that resolves with the given data after two .eq() calls */
function membersMock(data: Array<{ user_id: string }>) {
  const resolveWith = { data, error: null };
  const eq2 = vi.fn().mockResolvedValue(resolveWith);
  const eq1 = vi.fn().mockReturnValue({ eq: eq2 });
  return { select: vi.fn().mockReturnValue({ eq: eq1 }) };
}

describe("deleteRoleAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when role_id is missing", async () => {
    const result = await deleteRoleAction(undefined, makeFormData({}));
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

    const result = await deleteRoleAction(undefined, makeFormData({ role_id: "r-other" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not found/i);
  });

  it("allows deleting a default role when no one holds it", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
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
              // is_default is no longer selected — just id + slug
              data: { id: "r-1", slug: "manager" }
            }),
            delete: deleteSpy
          };
        }
        if (table === "organization_members") {
          return membersMock([]);
        }
        return {};
      })
    });

    const result = await deleteRoleAction(undefined, makeFormData({ role_id: "r-1" }));
    expect(result.ok).toBe(true);
  });

  it("rejects when any member (active or deactivated) holds this role", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "r-1", slug: "cashier" }
            })
          };
        }
        if (table === "organization_members") {
          return membersMock([{ user_id: "u-a" }, { user_id: "u-b" }]);
        }
        return {};
      })
    });

    const result = await deleteRoleAction(undefined, makeFormData({ role_id: "r-1" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Roles cannot be deleted when assigned to a user.");
  });

  it("deletes role on happy path", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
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
              data: { id: "r-1", slug: "cashier" }
            }),
            delete: deleteSpy
          };
        }
        if (table === "organization_members") {
          return membersMock([]);
        }
        return {};
      })
    });

    const result = await deleteRoleAction(undefined, makeFormData({ role_id: "r-1" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
  });
});
