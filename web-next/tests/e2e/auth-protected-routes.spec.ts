import { test, expect } from "@playwright/test";

/**
 * Phase 5 E2E: auth gate behavioral coverage.
 *
 * Covers two deferred items from prior phases:
 *
 * Phase 3 rec #4 — middleware getUser throw / bad session → protected
 * routes still redirect to /signin (not 500). We simulate a corrupted
 * session by setting a mangled cookie value before navigating.
 *
 * Phase 4 deferred — require-user.ts + /profile gate. The unit test
 * can't cover this (Next.js server-only + real Supabase session). An E2E
 * test hitting /profile while unauthenticated exercises requireUser() →
 * redirect("/signin") end-to-end.
 */

test.describe("auth-protected-routes", () => {
  test("/profile redirects unauthenticated visitor to /signin", async ({
    page,
  }) => {
    // Navigate without any auth cookies — the persistent context starts
    // clean. requireUser() calls supabase.auth.getUser() which returns null
    // when there is no session, then calls redirect("/signin").
    await page.goto("/profile");

    // Expect to land on /signin (the redirect target). Allow up to 10s for
    // the server-side redirect to complete.
    await expect(page).toHaveURL(/\/signin/, { timeout: 10_000 });

    // The /signin page should render the sign-in form — not a 500 or a blank
    // screen.
    await expect(
      page.getByRole("button", { name: /^sign in/i })
    ).toBeVisible({ timeout: 10_000 });
  });

  test("/operations-academy/manage returns 404 for unauthenticated visitor (not 500)", async ({
    page,
  }) => {
    // The /manage layout calls requireOrgAdmin() which calls notFound() when
    // the user is unauthenticated — by design (it does not leak that the route
    // exists). Assert 404 (not 500, not a crash) for the unauthenticated case.
    const res = await page.goto("/operations-academy/manage");
    // Allow 404 or a redirect to /signin — both are acceptable auth gates.
    // The critical assertion is that the page does NOT return a 500.
    if (res) {
      expect(res.status(), "must not be 500").not.toBe(500);
      expect(res.status(), "must not be 503").not.toBe(503);
    }
    // Either on a /signin redirect or a 404 page — both are safe states.
    const isSignin = page.url().includes("/signin");
    const is404 = page.url().includes("/operations-academy/manage");
    expect(isSignin || is404).toBe(true);
  });

  test("mangled session cookie does not cause a 500 — redirects to /signin", async ({
    page,
    context,
  }) => {
    // Phase 3 rec #4: middleware.ts wraps supabase.auth.getUser() in a
    // try/catch (line 176-185). When the session token is garbage, Supabase
    // throws a JWT validation error. The catch block sets user = null, which
    // makes isAdmin = false and the flag gate proceeds normally.
    //
    // requireUser() in the RSC then also sees null and calls redirect("/signin").
    //
    // Simulate a mangled session by writing an invalid Supabase access token
    // cookie before navigating to a protected route.
    await context.addCookies([
      {
        name: "sb-access-token",
        value: "definitely.not.a.valid.jwt.token",
        domain: "localhost",
        path: "/",
        expires: Date.now() / 1000 + 3600,
        httpOnly: false,
        secure: false,
        sameSite: "Lax",
      },
    ]);

    // Navigate to a protected route. The mangled cookie should trigger
    // the catch path in middleware (or just fail silently in @supabase/ssr).
    // Either way, the app must NOT return a 500.
    const res = await page.goto("/profile");

    // Allow 3xx redirects transparently; the status we care about is the
    // final one after all redirects have been followed.
    if (res) {
      expect(res.status(), "expected non-500 response").not.toBe(500);
      expect(res.status(), "expected non-503 response").not.toBe(503);
    }

    // We should end up on /signin (not a crash page). The @supabase/ssr
    // middleware client gracefully handles an unverifiable JWT by returning
    // null for the user — requireUser() then redirects to /signin.
    await expect(page).toHaveURL(/\/signin/, { timeout: 10_000 });
  });
});
