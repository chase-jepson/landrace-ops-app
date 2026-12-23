// web-next/lib/operations-academy/org/actions/accept-invite.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn()
}));

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  })
}));

import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { acceptInviteAction } from "./accept-invite";

function makeFormData(values: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.append(k, v);
  return fd;
}

const futureExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
const pastExpiry = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

function mockUserClient(user: { id: string; email: string } | null) {
  (createServerClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user } }) }
  });
}

describe("acceptInviteAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns fieldErrors when invite_id is missing", async () => {
    const result = await acceptInviteAction(undefined, makeFormData({}));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.invite_id).toBeDefined();
  });

  it("rejects unauthenticated calls", async () => {
    mockUserClient(null);
    const result = await acceptInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/sign in/i);
  });

  it("rejects expired invite", async () => {
    mockUserClient({ id: "u-1", email: "user@example.com" });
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
            expires_at: pastExpiry,
            accepted_at: null
          }
        })
      }))
    });

    const result = await acceptInviteAction(undefined, makeFormData({ invite_id: "inv-1" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/expired/i);
  });

  it("is idempotent when invite already accepted — redirects without double-insert", async () => {
    mockUserClient({ id: "u-1", email: "user@example.com" });
    const insertSpy = vi.fn();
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
            accepted_at: "2026-01-01T00:00:00Z"
          }
        }),
        insert: insertSpy
      }))
    });

    await expect(
      acceptInviteAction(undefined, makeFormData({ invite_id: "inv-1" }))
    ).rejects.toThrow(/REDIRECT:\/operations-academy/);
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("inserts member + stores and stamps accepted_at on happy path", async () => {
    mockUserClient({ id: "u-1", email: "user@example.com" });
    const insertSpy = vi.fn().mockResolvedValue({ error: null });
    const updateSpy = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });

    let memberCheckCall = true;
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
                role_slug: "budtender",
                store_ids: ["s-1", "s-2"],
                expires_at: futureExpiry,
                accepted_at: null
              }
            }),
            update: updateSpy
          };
        }
        if (table === "organization_members") {
          if (memberCheckCall) {
            memberCheckCall = false;
            return {
              select: vi.fn().mockReturnThis(),
              eq: vi.fn().mockReturnThis(),
              maybeSingle: vi.fn().mockResolvedValue({ data: null }) // not yet a member
            };
          }
          return { insert: insertSpy };
        }
        if (table === "organization_member_stores") {
          return { insert: insertSpy };
        }
        return {};
      })
    });

    await expect(
      acceptInviteAction(undefined, makeFormData({ invite_id: "inv-1" }))
    ).rejects.toThrow(/REDIRECT:\/operations-academy/);
    expect(insertSpy).toHaveBeenCalledTimes(2); // member + stores
    expect(updateSpy).toHaveBeenCalled(); // stamp accepted_at
  });
});
