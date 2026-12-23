// web-next/lib/operations-academy/org/actions/invite-member.test.ts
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
import { inviteMemberAction } from "./invite-member";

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

describe("inviteMemberAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns fieldErrors when email is missing", async () => {
    const result = await inviteMemberAction(
      undefined,
      makeFormData({ store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.email).toBeDefined();
  });

  it("returns fieldErrors when no stores provided", async () => {
    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "test@example.com" })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.store_ids).toBeDefined();
  });

  it("rejects when no seats available", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 2, consumed: 2, available: 0, activeMembers: 2, deactivatedMembers: 0, pendingInvites: 0
    });
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        in: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: null }),
        then: vi.fn()
      }))
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "new@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/no seats/i);
  });

  it("rejects store_ids not belonging to the org", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          // Returns only 0 matching stores (wrong org)
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [] })
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null })
        };
      })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "new@example.com", store_ids: ["s-other-org"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/invalid store/i);
  });

  it("rejects when email is already an active member", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_invites") {
          // First call: check for accepted invite (active member)
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            gt: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "inv-1", accepted_at: "2026-01-01T00:00:00Z" } })
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null })
        };
      }),
      rpc: vi.fn().mockResolvedValue({ data: null })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "member@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already a member/i);
  });

  it("rejects when a pending invite already exists", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        if (table === "organization_invites") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            gt: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { id: "inv-1" } })
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null })
        };
      }),
      rpc: vi.fn().mockResolvedValue({ data: null })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "pending@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already pending/i);
  });

  it("inserts invite and sends email on happy path", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    const insertSpy = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "inv-new" }, error: null })
      })
    });
    const inviteByEmailSpy = vi.fn().mockResolvedValue({ data: {}, error: null });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        if (table === "organization_invites") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            is: vi.fn().mockReturnThis(),
            gt: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            insert: insertSpy
          };
        }
        return {};
      }),
      auth: { admin: { inviteUserByEmail: inviteByEmailSpy } },
      rpc: vi.fn().mockResolvedValue({ data: null })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "new@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(true);
    expect(insertSpy).toHaveBeenCalled();
    expect(inviteByEmailSpy).toHaveBeenCalledWith(
      "new@example.com",
      expect.objectContaining({ data: expect.objectContaining({ org_id: "o-1" }) })
    );
  });

  it("path 1: directly grants membership when email already has an account", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    const memberInsertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    const memberStoresInsertSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    const inviteByEmailSpy = vi.fn();

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null }),
            insert: memberInsertSpy
          };
        }
        if (table === "organization_member_stores") {
          return { insert: memberStoresInsertSpy };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null })
        };
      }),
      auth: { admin: { inviteUserByEmail: inviteByEmailSpy } },
      rpc: vi.fn().mockResolvedValue({ data: "u-existing", error: null })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "existing@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(true);
    expect(memberInsertSpy).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "u-existing", org_id: "o-1" })
    );
    expect(memberStoresInsertSpy).toHaveBeenCalled();
    expect(inviteByEmailSpy).not.toHaveBeenCalled();
  });

  it("path 1: rejects when existing user is already a member of this org", async () => {
    (requireOrgAdmin as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(adminCtx);
    (getSeatMath as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
      cap: 10, consumed: 1, available: 9, activeMembers: 1, deactivatedMembers: 0, pendingInvites: 0
    });

    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_stores") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            in: vi.fn().mockResolvedValue({ data: [{ id: "s-1" }] })
          };
        }
        if (table === "organization_members") {
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: { user_id: "u-existing" } })
          };
        }
        return {
          select: vi.fn().mockReturnThis(),
          eq: vi.fn().mockReturnThis(),
          maybeSingle: vi.fn().mockResolvedValue({ data: null })
        };
      }),
      rpc: vi.fn().mockResolvedValue({ data: "u-existing", error: null })
    });

    const result = await inviteMemberAction(
      undefined,
      makeFormData({ email: "existing@example.com", store_ids: ["s-1"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already a member/i);
  });
});
