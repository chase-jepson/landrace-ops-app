import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

const exchangeCodeForSessionMock = vi.fn();
const getUserMock = vi.fn();
const maybeSingleMock = vi.fn();

vi.mock("../../../lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: (...args: unknown[]) => exchangeCodeForSessionMock(...args),
      getUser: () => getUserMock()
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => maybeSingleMock()
        })
      })
    })
  }))
}));

import { GET } from "./route";

describe("GET /auth/callback, Phase 29 baseline behaviour preserved", () => {
  beforeEach(() => {
    exchangeCodeForSessionMock.mockReset();
    getUserMock.mockReset();
    maybeSingleMock.mockReset();
    // Default: no user (Phase 29 edge race), falls through to `next` redirect.
    getUserMock.mockResolvedValue({ data: { user: null } });
  });

  it("redirects to /signin?error=missing_code when code param absent", async () => {
    const req = new NextRequest("https://example.com/auth/callback");
    const res = await GET(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=missing_code");
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
  });

  it("redirects to /signin?error=exchange_failed when exchange returns error", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: { message: "bad code" } });
    const req = new NextRequest("https://example.com/auth/callback?code=abc");
    const res = await GET(req);
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=exchange_failed");
  });

  it("redirects to /profile on successful exchange when no session user (edge race)", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
    const req = new NextRequest("https://example.com/auth/callback?code=abc");
    const res = await GET(req);
    expect(res.headers.get("location")).toBe("https://example.com/profile");
  });

  it("calls exchangeCodeForSession with the exact code from query", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
    const req = new NextRequest("https://example.com/auth/callback?code=super-secret-code-123");
    await GET(req);
    expect(exchangeCodeForSessionMock).toHaveBeenCalledWith("super-secret-code-123");
  });
});
