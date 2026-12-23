import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { USER_A_ID } from "./fixtures";

// Phase 30 Plan 30-04, /auth/callback onboarding-redirect behaviour.
// The route exchanges the OAuth/email code, looks up the user's profile, and
// routes first-time users to /operations-academy/onboarding. Returning users
// go to ?next= (if safe) or /profile.

const exchangeCodeForSessionMock = vi.fn();
const getUserMock = vi.fn();
const maybeSingleMock = vi.fn();
const selectSpy = vi.fn();
const eqSpy = vi.fn();

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: (...args: unknown[]) => exchangeCodeForSessionMock(...args),
      getUser: () => getUserMock()
    },
    from: (table: string) => {
      return {
        select: (cols: string) => {
          selectSpy(table, cols);
          return {
            eq: (col: string, value: string) => {
              eqSpy(col, value);
              return {
                maybeSingle: () => maybeSingleMock()
              };
            }
          };
        }
      };
    }
  }))
}));

// Import AFTER the vi.mock so the mock is active at module load time.
import { GET } from "../../../app/auth/callback/route";

function req(search: string): NextRequest {
  return new NextRequest(new URL(`https://example.com/auth/callback${search}`));
}

describe("Plan 30-04, /auth/callback onboarding redirect", () => {
  beforeEach(() => {
    exchangeCodeForSessionMock.mockReset();
    getUserMock.mockReset();
    maybeSingleMock.mockReset();
    selectSpy.mockReset();
    eqSpy.mockReset();
    exchangeCodeForSessionMock.mockResolvedValue({ error: null });
  });

  it("missing code → /signin?error=missing_code", async () => {
    const res = await GET(req(""));
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=missing_code");
    expect(exchangeCodeForSessionMock).not.toHaveBeenCalled();
  });

  it("exchange error → /signin?error=exchange_failed", async () => {
    exchangeCodeForSessionMock.mockResolvedValue({ error: { message: "bad code" } });
    const res = await GET(req("?code=abc"));
    expect(res.headers.get("location")).toBe("https://example.com/signin?error=exchange_failed");
  });

  it("authenticated user with NO profile row → /operations-academy/onboarding", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({ data: null });
    const res = await GET(req("?code=abc"));
    expect(res.headers.get("location")).toBe("https://example.com/operations-academy/onboarding");
  });

  it("authenticated user with role_slug=NULL and not_in_industry=false → /operations-academy/onboarding", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: null, not_in_industry: false }
    });
    const res = await GET(req("?code=abc"));
    expect(res.headers.get("location")).toBe("https://example.com/operations-academy/onboarding");
  });

  it("authenticated user with role_slug='budtender' → /profile (default next fallback)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: "budtender", not_in_industry: false }
    });
    const res = await GET(req("?code=abc"));
    expect(res.headers.get("location")).toBe("https://example.com/profile");
  });

  it("authenticated user with not_in_industry=true → /profile (onboarding complete)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: null, not_in_industry: true }
    });
    const res = await GET(req("?code=abc"));
    expect(res.headers.get("location")).toBe("https://example.com/profile");
  });

  it("open-redirect guard: ?next=https://evil.example → /profile", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: "budtender", not_in_industry: false }
    });
    const res = await GET(req("?code=abc&next=https://evil.example"));
    expect(res.headers.get("location")).toBe("https://example.com/profile");
  });

  it("safe ?next=/curated-catalog for returning user → /curated-catalog", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: "budtender", not_in_industry: false }
    });
    const res = await GET(req("?code=abc&next=/curated-catalog"));
    expect(res.headers.get("location")).toBe("https://example.com/curated-catalog");
  });

  it("first-time user goes to onboarding, carrying ?next= through it (#345)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({ data: null });
    const res = await GET(req("?code=abc&next=/curated-catalog"));
    // #345: the return-to now survives onboarding so a user who signed up to
    // open a gated page lands on it after finishing their profile.
    expect(res.headers.get("location")).toBe(
      "https://example.com/operations-academy/onboarding?next=%2Fcurated-catalog"
    );
  });

  it("profile lookup is scoped by the authenticated user's id (not a client-supplied id)", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: USER_A_ID } } });
    maybeSingleMock.mockResolvedValue({
      data: { role_slug: "budtender", not_in_industry: false }
    });
    await GET(req("?code=abc"));
    expect(selectSpy).toHaveBeenCalledWith("user_profiles", "role_slug, not_in_industry");
    expect(eqSpy).toHaveBeenCalledWith("user_id", USER_A_ID);
  });
});
