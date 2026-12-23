// web-next/lib/operations-academy/org/actions/revoke-invite.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("@/lib/operations-academy/org/auth", () => ({
  requireOrgAdmin: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import { revokeInviteAction } from "./revoke-invite";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

describe("revokeInviteAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns fieldErrors when invite_id is missing", async () => {
    const result = await revokeInviteAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.invite_id).toBeDefined();
  });

  it("rejects invite that belongs to a different org", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null }) // not found in org
      }))
    });

    const result = await revokeInviteAction(undefined, makeFormData({ invite_id: "inv-other" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not found/i);
  });

  it("rejects invite that has already been accepted", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: { id: "inv-1", org_id: "o-1", accepted_at: "2026-01-01T00:00:00Z" }
        })
      }))
    });

    const result = await revokeInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already accepted/i);
  });

  it("deletes the invite on happy path", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_invites") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: { id: "inv-1", org_id: "o-1", accepted_at: null }
            }),
            delete: deleteSpy
          };
        }
        return {};
      })
    });

    const result = await revokeInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
  });
});
