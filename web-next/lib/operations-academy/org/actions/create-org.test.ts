// web-next/lib/operations-academy/org/actions/create-org.test.ts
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
import { createOrgAction } from "./create-org";

function mockUserClient(user: { id: string } | null) {
  (createServerClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: { getUser: vi.fn().mockResolvedValue({ data: { user } }) }
  });
}

function makeFormData(values: Record<string, string | string[]>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) {
    if (Array.isArray(v)) v.forEach((entry) => fd.append(k, entry));
    else fd.append(k, v);
  }
  return fd;
}

describe("createOrgAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns fieldErrors when name is missing", async () => {
    const result = await createOrgAction(undefined, makeFormData({ store_names: ["Main"] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.name).toBeDefined();
  });

  it("returns fieldErrors when no stores provided", async () => {
    const result = await createOrgAction(
      undefined,
      makeFormData({ name: "Greenleaf", store_names: [] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.stores).toBeDefined();
  });

  it("rejects unauthenticated calls", async () => {
    mockUserClient(null);
    const result = await createOrgAction(
      undefined,
      makeFormData({ name: "Greenleaf", store_names: ["Main"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/sign in/i);
  });

  it("blocks creation when user already admins an org", async () => {
    mockUserClient({ id: "u-1" });
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn(() => ({
        select: vi.fn().mockReturnThis(),
        eq: vi.fn().mockReturnThis(),
        maybeSingle: vi.fn().mockResolvedValue({ data: { org_id: "o-existing" } })
      }))
    });
    const result = await createOrgAction(
      undefined,
      makeFormData({ name: "Greenleaf", store_names: ["Main"] })
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already an admin/i);
  });

  it("creates org + admin + stores + default roles in one call", async () => {
    mockUserClient({ id: "u-1" });
    const rpcSpy = vi.fn().mockResolvedValue({ data: null, error: null });
    const insertSpy = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({ data: { id: "o-new" }, error: null })
      })
    });
    const ins = vi.fn().mockResolvedValue({ error: null });

    let firstCall = true;
    (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
      from: vi.fn((table: string) => {
        if (table === "organization_admins" && firstCall) {
          firstCall = false;
          return {
            select: vi.fn().mockReturnThis(),
            eq: vi.fn().mockReturnThis(),
            maybeSingle: vi.fn().mockResolvedValue({ data: null })
          };
        }
        if (table === "organizations") {
          return { insert: insertSpy };
        }
        if (table === "organization_admins") {
          return { insert: ins };
        }
        if (table === "organization_stores") {
          return { insert: ins };
        }
        return {};
      }),
      rpc: rpcSpy
    });

    await expect(
      createOrgAction(undefined, makeFormData({ name: "Greenleaf", store_names: ["Main", "West"] }))
    ).rejects.toThrow(/REDIRECT:\/operations-academy\/manage\/team-members/);
    expect(rpcSpy).toHaveBeenCalledWith("seed_org_default_roles", { p_org_id: "o-new" });
  });
});
