import { describe, it, expect, vi, beforeEach } from "vitest";

// --- auth mock ---
const mockRequireAdmin = vi.fn();
vi.mock("@/lib/admin/auth", () => ({ requireAdmin: mockRequireAdmin }));

// --- server-only bypass ---
vi.mock("server-only", () => ({}));

// --- getSeatMath mock ---
const mockGetSeatMath = vi.fn();
vi.mock("@/lib/operations-academy/org/queries", () => ({
  getSeatMath: mockGetSeatMath,
}));

// --- supabase mock: build the chain bottom-up ---
// We need: from(table).select(...).eq(...).maybeSingle()
//          from(table).update({...}).eq(...)
// Use a factory so each test can control what maybeSingle / update return.

let mockOrgLookupResult: { data: unknown; error: unknown } = {
  data: { seat_cap: 20 },
  error: null,
};
let mockUpdateResult: { data: unknown; error: unknown } = { data: null, error: null };

const mockSupabase = {
  from: vi.fn().mockImplementation((table: string) => {
    if (table === "organizations") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue(mockOrgLookupResult),
          }),
        }),
        update: vi.fn().mockReturnValue({
          eq: vi.fn().mockResolvedValue(mockUpdateResult),
        }),
      };
    }
    return { select: vi.fn(), update: vi.fn() };
  }),
};

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn().mockResolvedValue(mockSupabase),
}));

const { setSeatCapAction } = await import("./set-seat-cap-action");

function makeFormData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

const SEAT_MATH_10 = {
  cap: 20,
  consumed: 10,
  available: 10,
  activeMembers: 8,
  deactivatedMembers: 2,
  pendingInvites: 0,
};

// Must be a valid RFC-4122 UUID (Zod v4 enforces version and variant bits).
const VALID_ORG_ID = "550e8400-e29b-41d4-a716-446655440000";

describe("setSeatCapAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      id: "admin-1",
      email: "admin@landraceops.com",
      user_role: "admin",
    });
    mockGetSeatMath.mockResolvedValue(SEAT_MATH_10);
    mockOrgLookupResult = { data: { seat_cap: 20 }, error: null };
    mockUpdateResult = { data: null, error: null };
    // Re-wire the mock to pick up the updated closure values.
    mockSupabase.from.mockImplementation((table: string) => {
      if (table === "organizations") {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              maybeSingle: vi.fn().mockResolvedValue(mockOrgLookupResult),
            }),
          }),
          update: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue(mockUpdateResult),
          }),
        };
      }
      return { select: vi.fn(), update: vi.fn() };
    });
  });

  it("propagates notFound when called by a non-admin (requireAdmin throws)", async () => {
    mockRequireAdmin.mockImplementationOnce(() => {
      const err = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
      err.digest = "NEXT_NOT_FOUND";
      throw err;
    });
    const fd = makeFormData({ org_id: VALID_ORG_ID, seat_cap: "25" });
    await expect(setSeatCapAction(undefined, fd)).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("returns { ok: false } when seat_cap is below current consumption", async () => {
    // consumed = 10; trying to set cap to 5 should fail.
    const fd = makeFormData({ org_id: VALID_ORG_ID, seat_cap: "5" });
    const result = await setSeatCapAction(undefined, fd);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/consumed/i);
      expect(result.fieldErrors?.seat_cap).toBeDefined();
    }
  });

  it("returns { ok: true } and updates organizations.seat_cap on happy path", async () => {
    // consumed = 10; setting cap to 15 is valid.
    const fd = makeFormData({ org_id: VALID_ORG_ID, seat_cap: "15" });
    const result = await setSeatCapAction(undefined, fd);
    expect(result.ok).toBe(true);
  });
});
