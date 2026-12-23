// web-next/lib/operations-academy/org/actions/reactivate-member.test.ts
import { describe, it, expect, vi, beforeEach, type Mock } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("../auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import { reactivateMemberAction } from "./reactivate-member";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("reactivateMemberAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (requireOrgAdmin as Mock).mockResolvedValue(adminCtx);
  });

  it("returns fieldError when user_id is missing", async () => {
    const result = await reactivateMemberAction(undefined, makeFormData({}));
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

    const result = await reactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-stranger" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not a member/i);
  });

  it("rejects when member is not currently deactivated", async () => {
    (createServiceRoleClient as Mock).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { user_id: "u-2", deactivated_at: null }
        })
      }))
    });

    const result = await reactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not deactivated/i);
  });

  it("reactivates member on happy path", async () => {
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
              data: { user_id: "u-2", deactivated_at: "2026-04-01T00:00:00Z" }
            }),
            update: updateSpy
          };
        }
        return {};
      })
    });

    const result = await reactivateMemberAction(
      undefined,
      makeFormData({ user_id: "u-2" })
    );
    expect(result.ok).toBe(true);
    expect(updateSpy).toHaveBeenCalled();
  });
});
