// web-next/lib/operations-academy/org/actions/update-member.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { updateMemberAction } from "./update-member";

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

describe("updateMemberAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldErrors when store_ids is empty", async () => {
    const result = await updateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2", store_ids: [] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.store_ids).toBeDefined();
  });

  it("returns fieldErrors when user_id is missing", async () => {
    const result = await updateMemberAction(
      undefined,
      makeFormData({ store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.user_id).toBeDefined();
  });

  it("rejects when member does not belong to caller's org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        return {};
      })
    });

    const result = await updateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not a member/i);
  });

  it("rejects when a store does not belong to org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-2" } })
          };
        }
        if (table === "organization_stores") {
          // Returns only 0 matching stores
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        return {};
      })
    });

    const result = await updateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2", store_ids: ["s-bad"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/store/i);
  });

  it("rejects when role_slug does not belong to org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-2" } })
          };
        }
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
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

    const result = await updateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2", role_slug: "nonexistent-role", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/role/i);
  });

  it("updates role_slug and replaces store rows on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });
    const insertSpy = vi.fn().mockResolvedValue({ error: null });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-2" } }),
            update: updateSpy
          };
        }
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_roles") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { slug: "manager" } })
          };
        }
        if (table === "organization_member_stores") {
          return {
            delete: deleteSpy,
            insert: insertSpy
          };
        }
        return {};
      })
    });

    const result = await updateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2", role_slug: "manager", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalled();
    expect(deleteSpy).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
  });
});
