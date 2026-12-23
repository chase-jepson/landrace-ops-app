import { test, expect } from "@playwright/test";
import { E2E_USER_EMAIL, E2E_USER_PASSWORD } from "./helpers/test-config";
import { getRecoveryOtp, restorePasswordByAdmin } from "./helpers/admin";
import { signInAsTestUser } from "./helpers/auth";

/**
 * Test-coverage H-9: password recovery happy path.
 *
 * Specifically regression-tests commit 5b33957: Supabase's default
 * recovery OTP is 8 digits, not 6. The reset form must accept the full
 * 8-digit code and the verify must succeed end-to-end.
 *
 * Flow:
 *   1. POST /forgot-password with the test user's email.
 *   2. Pull the 8-digit OTP via the admin `generate_link` endpoint.
 *      (Same OTP Supabase would have emailed; available because we use
 *       the service-role key.)
 *   3. Enter (email, code, new password) on /auth/reset-password.
 *   4. Assert redirect to /operations-academy.
 *   5. Sign in with the new password to confirm rotation took effect.
 *   6. afterAll restores the canonical fixture password via the admin API
 *      (NOT the UI flow) so the signin/quiz specs that rely on
 *      E2E_USER_PASSWORD still work. Restoring via admin avoids spending
 *      a second OTP, which would otherwise hit Supabase's per-user OTP
 *      rate limit on top of our per-IP one.
 */

test.describe.configure({ mode: "serial" });

const TEMP_NEW_PASSWORD = "Recovery-E2E-Temp-2026!";

/**
 * The /auth/reset-password action rate-limits 5 attempts per 15 minutes
 * per client IP. Stamp a unique x-forwarded-for per spec run so each
 * Playwright invocation looks like a new IP. The rate-limit IP fallback
 * chain is `cf-connecting-ip` -> `x-forwarded-for` -> "0.0.0.0".
 */
function uniqueClientIp(): string {
  const a = (Math.floor(Math.random() * 200) + 10).toString();
  const b = Math.floor(Math.random() * 256).toString();
  const c = Math.floor(Math.random() * 256).toString();
  const d = Math.floor(Math.random() * 256).toString();
  return `${a}.${b}.${c}.${d}`;
}

test.use({
  extraHTTPHeaders: {
    "x-forwarded-for": uniqueClientIp(),
  },
});

test.describe("auth-recovery", () => {
  test.afterAll(async () => {
    // Always restore the canonical password so other specs that sign in
    // as E2E_USER_EMAIL / E2E_USER_PASSWORD still work, even if the
    // earlier test failed mid-flight.
    await restorePasswordByAdmin(E2E_USER_EMAIL, E2E_USER_PASSWORD);
  });

  test("OTP flow rotates the password (8-digit verify regression)", async ({
    page,
  }) => {
    // Step 1
    await page.goto("/forgot-password");
    await page.getByLabel("Email").fill(E2E_USER_EMAIL);
    await page.getByRole("button", { name: /^send reset link/i }).click();
    await expect(page.getByRole("status")).toBeVisible({ timeout: 15_000 });

    // Step 2
    const tempOtp = await getRecoveryOtp(E2E_USER_EMAIL);
    expect(tempOtp, "admin generate_link must return email_otp").not.toBeNull();
    expect(tempOtp!).toMatch(/^\d{8}$/);

    // Step 3
    await page.goto(
      `/auth/reset-password?email=${encodeURIComponent(E2E_USER_EMAIL)}`
    );
    await page.getByLabel("Verification code").fill(tempOtp!);
    await page.getByLabel("New password", { exact: true }).fill(TEMP_NEW_PASSWORD);
    await page.getByLabel("Confirm new password").fill(TEMP_NEW_PASSWORD);
    await page.getByRole("button", { name: /^save new password/i }).click();
    await expect(page).toHaveURL(/\/operations-academy(\/|$)/, { timeout: 20_000 });

    // Step 5: confirm the rotation took effect by signing in fresh with
    // the temp password. afterAll resets to canonical so other specs
    // still work.
    await page.context().clearCookies();
    await signInAsTestUser(page, {
      email: E2E_USER_EMAIL,
      password: TEMP_NEW_PASSWORD,
    });
    await expect(page).not.toHaveURL(/\/signin/, { timeout: 15_000 });
  });
});
