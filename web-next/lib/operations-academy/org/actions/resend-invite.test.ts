// web-next/lib/operations-academy/org/actions/resend-invite.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("@/lib/operations-academy/org/auth", () => ({
  requireOrgAdmin: vi.fn()
}));

vi.mock("@/lib/operations-academy/org/queries", () => ({
  getSeatMath: vi.fn()
}));

import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import { getSeatMath } from "@/lib/operations-academy/org/queries";
import { resendInviteAction } from "./resend-invite";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const adminCtx = {
  userId: "u-admin",
  org: { id: "o-1", name: "Greenleaf", seatCap: 10, overdueDays: 30 }
};

const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const pastExpiry = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

describe("resendInviteAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns fieldErrors when invite_id is missing", async () => {
    const result = await resendInviteAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.invite_id).toBeDefined();
  });

  it("rejects invite that belongs to a different org", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null })
      }))
    });

    const result = await resendInviteAction(undefined, makeFormData({ invite_id: "inv-other" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not found/i);
  });

  it("re-triggers email without touching DB for a pending (non-expired) invite", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    const inviteByEmailSpy = vi.fn().mockResolvedValue({ data: {}, error: null });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({
          data: {
            id: "inv-1",
            org_id: "o-1",
            email: "user@example.com",
            role_slug: null,
            store_ids: ["s-1"],
            expires_at: futureExpiry,
            accepted_at: null
          }
        })
      })),
      auth: { admin: { inviteUserByEmail: inviteByEmailSpy } }
    });

    const result = await resendInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(true);
    expect(inviteByEmailSpy).toHaveBeenCalledWith("user@example.com", expect.anything());
  });

  it("deletes expired invite and creates a new one", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    const deleteSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });
    const insertSpy = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "inv-new" }, error: null })
      })
    });
    const inviteByEmailSpy = vi.fn().mockResolvedValue({ data: {}, error: null });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_invites") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: "inv-1",
                org_id: "o-1",
                email: "user@example.com",
                role_slug: null,
                store_ids: ["s-1"],
                expires_at: pastExpiry,
                accepted_at: null
              }
            }),
            delete: deleteSpy,
            insert: insertSpy
          };
        }
        return {};
      }),
      auth: { admin: { inviteUserByEmail: inviteByEmailSpy } }
    });

    const result = await resendInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(true);
    expect(deleteSpy).toHaveBeenCalled();
    expect(insertSpy).toHaveBeenCalled();
    expect(inviteByEmailSpy).toHaveBeenCalled();
  });
});
