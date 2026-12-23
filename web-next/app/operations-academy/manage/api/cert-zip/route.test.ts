import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// Mock requireOrgAdmin so we can control auth behaviour in tests.
const mockRequireOrgAdmin = vi.fn();
vi.mock("@/lib/operations-academy/org/auth", () => ({
  requireOrgAdmin: mockRequireOrgAdmin,
}));

const { GET } = await import("./route");

const ORG_CTX = {
  userId: "user-admin",
  org: { id: "org-1", name: "Acme", seatCap: 10, overdueDays: 30 },
};

describe("GET /operations-academy/manage/api/cert-zip", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 501 with TODO message for an authenticated admin", async () => {
    mockRequireOrgAdmin.mockResolvedValueOnce(ORG_CTX);

    const req = new NextRequest("http://localhost/operations-academy/manage/api/cert-zip");
    const res = await GET(req);

    expect(res.status).toBe(501);
    const body = await res.json();
    expect(body.error).toMatch(/wave 6/i);
  });

  it("propagates notFound for unauthenticated callers (requireOrgAdmin throws)", async () => {
    // requireOrgAdmin calls notFound() which throws a Next.js NEXT_NOT_FOUND error.
    mockRequireOrgAdmin.mockImplementationOnce(() => {
      const err = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
      err.digest = "NEXT_NOT_FOUND";
      throw err;
    });

    const req = new NextRequest("http://localhost/operations-academy/manage/api/cert-zip");
    await expect(GET(req)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});
