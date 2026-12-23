import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { signInAsTestUser } from "./helpers/auth";
import { createClient } from "@supabase/supabase-js";

/**
 * Issue #15: E2E coverage for the org-admin invite flow.
 *
 * Fixtures (seeded by scripts/seed_e2e_fixtures.py):
 *   - The persistent e2e-test@landraceops.com user
 *   - An __e2e__ organization with seat_cap=10, plan_tier=single-store
 *   - One organization_store under that org
 *   - An organization_admins row linking the test user to the org
 *
 * Flow:
 *   1. Sign in as the test user.
 *   2. Navigate to /operations-academy/manage/team-members.
 *   3. Open the Invite dialog.
 *   4. Fill in a fresh e2e-invite-{uuid}@landraceops.com email + select
 *      a store.
 *   5. Submit.
 *   6. Assert the new email appears in the members table with a
 *      "pending" or "invited" status pill.
 *
 * Teardown: deletes the organization_invites row created by the test
 * (keyed on email) so the test is idempotent across re-runs.
 */

const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

test.describe("org-admin invite flow", () => {
  let inviteEmail = "";

  test.beforeEach(() => {
    // Fresh email per test run so a previous successful run does not
    // collide with this one. Teardown still cleans up by email regardless.
    inviteEmail = `e2e-invite-${randomUUID().slice(0, 8)}@landraceops.com`;
  });

  test.afterEach(async () => {
    if (!SUPABASE_URL || !SERVICE_KEY || !inviteEmail) return;
    const sb = createClient(SUPABASE_URL, SERVICE_KEY);
    await sb.from("organization_invites").delete().eq("email", inviteEmail);
    // The invite flow does NOT create an auth.users row at send-time
    // (that happens on accept), so there is nothing else to clean up.
  });

  test("invite dialog creates a pending invite row in the members table", async ({
    page,
  }) => {
    await signInAsTestUser(page);

    await page.goto("/operations-academy/manage/team-members");
    const inviteButton = page.getByRole("button", { name: /invite member/i });
    await expect(inviteButton).toBeVisible({ timeout: 10_000 });
    await inviteButton.click();

    // The invite dialog opens. Email + store checkbox + submit live inside it.
    const emailInput = page.locator('input[name="email"]');
    await expect(emailInput).toBeVisible({ timeout: 5_000 });
    await emailInput.fill(inviteEmail);

    // Pick the first available store. The fixture seeded exactly one.
    const storeCheckbox = page
      .locator('input[type="checkbox"][name="store_ids"]')
      .first();
    await expect(storeCheckbox).toBeVisible();
    await storeCheckbox.check();

    // Submit. The dialog closes once the members-table refetch lands.
    await page.getByRole("button", { name: /send invite/i }).click();

    // After the dialog closes, the table refreshes and the new email
    // should appear as a row. Allow up to 15s for the round-trip.
    const row = page
      .locator("table")
      .getByRole("row", {
        name: new RegExp(inviteEmail.replace(/\./g, "\\."), "i"),
      });
    await expect(row).toBeVisible({ timeout: 15_000 });
    // The status column renders either "Pending" or "Invited" depending
    // on the members-table copy. Accept either to keep the test
    // resilient to small label tweaks.
    await expect(row).toContainText(/pending|invited/i);
  });
});
