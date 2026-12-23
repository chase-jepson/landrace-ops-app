// web-next/lib/operations-academy/org/auth.test.ts
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn()
}));

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: vi.fn()
}));

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  })
}));

import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "./auth";

function mockUserClient(userId: string | null) {
  (createServerClient as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    auth: {
      getUser: vi
        .fn()
        .mockResolvedValue({ data: { user: userId ? { id: userId } : null } })
    }
  });
}

function mockServiceRoleClient(opts: {
  adminRow?: { org_id: string } | null;
  org?: { id: string; name: string; seat_cap: number; overdue_days: number } | null;
}) {
  const handlers: Record<string, () => unknown> = {
    organization_admins: () => ({ data: opts.adminRow ?? null }),
    organizations: () => ({ data: opts.org ?? null })
  };
  (createServiceRoleClient as unknown as ReturnType<typeof vi.fn>).mockReturnValue({
    from: vi.fn((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue(handlers[table]())
    }))
  });
}

describe("requireOrgAdmin", () => {
  beforeEach(() => vi.clearAllMocks());

  it("throws notFound when no user is authenticated", async () => {
    mockUserClient(null);
    mockServiceRoleClient({});
    await expect(requireOrgAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("throws notFound when user has no admin row", async () => {
    mockUserClient("u-1");
    mockServiceRoleClient({ adminRow: null });
    await expect(requireOrgAdmin()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("returns userId + org when user is an admin", async () => {
    mockUserClient("u-1");
    mockServiceRoleClient({
      adminRow: { org_id: "o-1" },
      org: { id: "o-1", name: "Greenleaf", seat_cap: 10, overdue_days: 30 }
    });
    const result = await requireOrgAdmin();
    expect(result.userId).toBe("u-1");
    expect(result.org.id).toBe("o-1");
    expect(result.org.name).toBe("Greenleaf");
    expect(result.org.seatCap).toBe(10);
  });
});
