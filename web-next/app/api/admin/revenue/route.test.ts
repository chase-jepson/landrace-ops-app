import { describe, it, expect, vi, beforeEach } from "vitest";

// Phase 3.1 M-7 (web-next): the /api/admin/revenue Next.js proxy MUST gate
// on requireAdmin() before forwarding to FastAPI. Single source of truth,
// faster reject, uniform audit log shape with the refund route. This test
// pins the gate so a future refactor can't silently strip it.

vi.mock("server-only", () => ({}));

const mockRequireAdmin = vi.fn();
vi.mock("@/lib/admin/auth", () => ({ requireAdmin: mockRequireAdmin }));

const mockGetRevenue = vi.fn();
vi.mock("@/lib/admin/client", () => ({
  getRevenue: (...args: unknown[]) => mockGetRevenue(...args)
}));

const { GET } = await import("./route");

function notFoundError(): Error {
  // Mirror the shape Next's notFound() throws — see refund/route.test.ts.
  const err = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
  err.digest = "NEXT_NOT_FOUND";
  return err;
}

describe("GET /api/admin/revenue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      id: "admin-1",
      email: "admin@landraceops.com",
      user_role: "admin"
    });
    mockGetRevenue.mockResolvedValue({
      daily: [{ date: "2026-05-03", cents: 100 }],
      recent: [],
      drift_state: { currently_firing: false }
    });
  });

  it("propagates notFound when the caller has no session (requireAdmin throws)", async () => {
    mockRequireAdmin.mockImplementationOnce(() => {
      throw notFoundError();
    });
    await expect(GET()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockGetRevenue).not.toHaveBeenCalled();
  });

  it("propagates notFound when the caller is authenticated but non-admin", async () => {
    // requireAdmin() applies the SAME notFound() to both unauthenticated AND
    // non-admin (per D-06 / ROADMAP SC #1: admin status is never advertised).
    mockRequireAdmin.mockImplementationOnce(() => {
      throw notFoundError();
    });
    await expect(GET()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockGetRevenue).not.toHaveBeenCalled();
  });

  it("calls requireAdmin BEFORE getRevenue", async () => {
    const order: string[] = [];
    mockRequireAdmin.mockImplementationOnce(async () => {
      order.push("requireAdmin");
      return { id: "admin-1", email: "a@b.com", user_role: "admin" };
    });
    mockGetRevenue.mockImplementationOnce(async () => {
      order.push("getRevenue");
      return { daily: [], recent: [], drift_state: null };
    });
    await GET();
    expect(order).toEqual(["requireAdmin", "getRevenue"]);
  });

  it("returns 200 with the revenue payload on the happy path", async () => {
    const res = await GET();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      daily: [{ date: "2026-05-03", cents: 100 }],
      recent: [],
      drift_state: { currently_firing: false }
    });
    expect(mockRequireAdmin).toHaveBeenCalledTimes(1);
    expect(mockGetRevenue).toHaveBeenCalledTimes(1);
  });

  it("returns 500 with the upstream error message when getRevenue throws", async () => {
    mockGetRevenue.mockRejectedValueOnce(new Error("upstream timeout"));
    const res = await GET();
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json).toMatchObject({ error: "upstream timeout" });
  });
});
