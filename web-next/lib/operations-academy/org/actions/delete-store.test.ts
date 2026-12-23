// web-next/lib/operations-academy/org/actions/delete-store.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { deleteStoreAction } from "./delete-store";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("deleteStoreAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when store_id is missing", async () => {
    const result = await deleteStoreAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.store_id).toBeDefined();
  });

  it("rejects when store does not belong to caller's org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        return {};
      })
    });

    const result = await deleteStoreAction(undefined, makeFormData({ store_id: "s-other" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not found/i);
  });

  it("rejects when deletion would orphan an active member", async () => {
    // Member u-2 has only this one store assigned; deleting it would leave them with no stores.
    let memberStoreCallCount = 0;
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "s-1" } })
          };
        }
        if (table === "organization_members") {
          // active members assigned to this store — u-2 is active
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ user_id: "u-2" }] })
          };
        }
        if (table === "organization_member_stores") {
          memberStoreCallCount++;
          if (memberStoreCallCount === 1) {
            // Fetch user_ids assigned to this store
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockResolvedValue({ data: [{ user_id: "u-2" }] })
            };
          }
          // Count total stores for u-2 (only 1 — would become 0 after delete)
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            neq: vi.fn().mockResolvedValue({ data: [] }) // no OTHER stores
          };
        }
        return {};
      })
    });

    const result = await deleteStoreAction(undefined, makeFormData({ store_id: "s-1" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/member/i);
  });

  it("deletes store on happy path (no active members assigned)", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "s-1" } }),
            delete: deleteSpy
          };
        }
        if (table === "organization_member_stores") {
          // No members assigned to this store
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        return {};
      })
    });

    const result = await deleteStoreAction(undefined, makeFormData({ store_id: "s-1" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
  });

  it("deletes store when active member has other stores remaining", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });

    let memberStoreCallCount = 0;
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "s-1" } }),
            delete: deleteSpy
          };
        }
        if (table === "organization_member_stores") {
          memberStoreCallCount++;
          if (memberStoreCallCount === 1) {
            // u-2 is assigned to this store
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockResolvedValue({ data: [{ user_id: "u-2" }] })
            };
          }
          // u-2 also has another store — so removal is safe
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            neq: vi.fn().mockResolvedValue({ data: [{ store_id: "s-2" }] })
          };
        }
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ user_id: "u-2" }] })
          };
        }
        return {};
      })
    });

    const result = await deleteStoreAction(undefined, makeFormData({ store_id: "s-1" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
  });
});
