// web-next/lib/operations-academy/org/actions/deactivate-member.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { deactivateMemberAction } from "./deactivate-member";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("deactivateMemberAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when user_id is missing", async () => {
    const result = await deactivateMemberAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.user_id).toBeDefined();
  });

  it("rejects when member does not belong to org", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null })
      }))
    });

    const result = await deactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-stranger" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not a member/i);
  });

  it("rejects when member is already deactivated", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { user_id: "u-2", deactivated_at: "2026-04-01T00:00:00Z", role: "member" }
        })
      }))
    });

    const result = await deactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already deactivated/i);
  });

  it("rejects when caller tries to deactivate themselves", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { user_id: "u-admin", deactivated_at: null, role: "member" }
        })
      }))
    });

    const result = await deactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-admin" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/yourself/i);
  });

  it("rejects when member is the only admin", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { user_id: "u-2", deactivated_at: null, role: "admin" }
            })
          };
        }
        if (table === "organization_admins") {
          // Return count = 1 (only one admin)
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockResolvedValue({ data: [{ user_id: "u-2" }], error: null })
          };
        }
        return {};
      })
    });

    const result = await deactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/only admin/i);
  });

  it("deactivates member on happy path", async () => {
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null })
      })
    });

    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { user_id: "u-2", deactivated_at: null, role: "member" }
            }),
            update: updateSpy
          };
        }
        return {};
      })
    });

    const result = await deactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalled();
  });
});
