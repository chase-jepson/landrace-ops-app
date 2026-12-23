import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { E2E_USER_EMAIL, E2E_USER_PASSWORD } from "./test-config";

/**
 * Sign the persistent E2E test user into the app via the /signin form.
 */
interface SignInOptions {
  email?: string;
  password?: string;
}

export async function signInAsTestUser(
  page: Page,
  options: SignInOptions = {}
): Promise<void> {
  const email = options.email ?? E2E_USER_EMAIL;
  const password = options.password ?? E2E_USER_PASSWORD;
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: /^sign in/i }).click();
  await expect(page).not.toHaveURL(/\/signin/, { timeout: 15_000 });
}
