// web-next/lib/operations-academy/org/actions/demote-admin.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { demoteAdminAction } from "./demote-admin";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("demoteAdminAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when user_id is missing", async () => {
    const result = await demoteAdminAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.user_id).toBeDefined();
  });

  it("rejects when user is not an admin of the caller's org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_admins") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        return {};
      })
    });

    const result = await demoteAdminAction(undefined, makeFormData({ user_id: "u-2" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not.*admin/i);
  });

  it("rejects when demotion would leave org with zero admins", async () => {
    let adminSelectCount = 0;
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_admins") {
          adminSelectCount++;
          if (adminSelectCount === 1) {
            // First call: verify target is admin of this org
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-admin" } })
            };
          }
          // Second call: count remaining admins — only 1 (the one being demoted)
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            neq: vi.fn().mockResolvedValue({ data: [] }) // no other admins
          };
        }
        return {};
      })
    });

    const result = await demoteAdminAction(undefined, makeFormData({ user_id: "u-admin" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/last admin/i);
  });

  it("deletes admin row on happy path", async () => {
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });

    let adminSelectCount = 0;
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_admins") {
          adminSelectCount++;
          if (adminSelectCount === 1) {
            // Verify target is admin
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-2" } })
            };
          }
          // Count remaining admins after demotion — at least one other admin remains
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            neq: vi.fn().mockResolvedValue({ data: [{ user_id: "u-admin" }] }),
            delete: deleteSpy
          };
        }
        return {};
      })
    });

    const result = await demoteAdminAction(undefined, makeFormData({ user_id: "u-2" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
  });

  it("returns error when delete fails", async () => {
    let adminSelectCount = 0;
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_admins") {
          adminSelectCount++;
          if (adminSelectCount === 1) {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-2" } })
            };
          }
          if (adminSelectCount === 2) {
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              neq: vi.fn().mockResolvedValue({ data: [{ user_id: "u-admin" }] })
            };
          }
          // Third call: delete
          return {
            delete: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({ error: { message: "db error" } })
              })
            })
          };
        }
        return {};
      })
    });

    const result = await demoteAdminAction(undefined, makeFormData({ user_id: "u-2" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBeTruthy();
  });
});
