import { test, expect } from "@playwright/test";
import {
  E2E_USER_EMAIL,
  E2E_USER_PASSWORD,
} from "./helpers/test-config";

/**
 * Test-coverage H-9: signin happy path + rejection paths against the live
 * Supabase project. Uses the persistent fixture user `e2e-test@landraceops.com`
 * seeded by `scripts/seed_e2e_fixtures.py`.
 */

test.describe("auth-signin", () => {
  test("signs in the persistent test user and redirects away from /signin", async ({
    page,
  }) => {
    await page.goto("/signin");
    await page.getByLabel("Email").fill(E2E_USER_EMAIL);
    await page.getByLabel("Password").fill(E2E_USER_PASSWORD);
    await page.getByRole("button", { name: /^sign in/i }).click();
    // Successful signin redirects to "/". The form may briefly stay on the
    // page while the action runs, so allow up to 15s for the redirect.
    await expect(page).not.toHaveURL(/\/signin/, { timeout: 15_000 });
  });

  test("rejects an incorrect password with a visible error", async ({ page }) => {
    await page.goto("/signin");
    await page.getByLabel("Email").fill(E2E_USER_EMAIL);
    await page.getByLabel("Password").fill("definitely-not-the-password-1234");
    await page.getByRole("button", { name: /^sign in/i }).click();
    // The action returns a generic "Email or password is incorrect" message.
    const error = page.getByRole("alert").filter({
      hasText: /email or password is incorrect/i,
    });
    await expect(error).toBeVisible({ timeout: 15_000 });
    // We must still be on /signin — no leak of "user exists" via redirect.
    await expect(page).toHaveURL(/\/signin/);
  });

  test("blocks submission when fields are empty", async ({ page }) => {
    await page.goto("/signin");
    // Native HTML5 `required` short-circuits the form action; we assert by
    // checking that we are still on /signin after a click attempt.
    await page.getByRole("button", { name: /^sign in/i }).click();
    await expect(page).toHaveURL(/\/signin/);
    // The email field should be flagged invalid by the browser.
    const emailValid = await page
      .getByLabel("Email")
      .evaluate((el) => (el as HTMLInputElement).validity.valid);
    expect(emailValid).toBe(false);
  });
});
