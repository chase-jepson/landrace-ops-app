import { test, expect } from "@playwright/test";
import { signInAsTestUser } from "./helpers/auth";

/**
 * Test-coverage for trivia host-create and player-join happy path.
 *
 * Flow:
 *   1. Sign in as the persistent test user (host).
 *   2. Navigate to /trivia/host/new.
 *   3. Select a category (Cannabis Knowledge).
 *   4. Click Create room - redirects to /trivia/host/LAND-{code}.
 *   5. Extract the code from the URL.
 *   6. In a separate browser context (player), navigate to /trivia/play/{code}.
 *   7. Enter a name and click Join.
 *   8. Assert that a welcome view renders (showing the player has joined).
 *
 * Requires:
 *   - Dev server at http://localhost:3000
 *   - E2E_TEST_USER_PASSWORD env var (from .env.local.sh or CI)
 */

test.describe("trivia host-create and player-join", () => {
  test("host creates a room and player joins, sees welcome", async ({
    browser,
    page,
  }) => {
    // Sign in as the persistent test user (host).
    await signInAsTestUser(page);

    // Navigate to the room creation page.
    await page.goto("/trivia/host/new");

    // Select a category (Cannabis Knowledge).
    const categoryCheckbox = page.getByLabel(/Cannabis Knowledge/);
    await expect(categoryCheckbox).toBeVisible({ timeout: 5_000 });
    await categoryCheckbox.check();

    // Click Create room.
    const createButton = page.getByRole("button", { name: /Create room/i });
    await expect(createButton).toBeVisible({ timeout: 5_000 });
    await createButton.click();

    // After creation, we redirect to /trivia/host/LAND-{code}.
    await expect(page).toHaveURL(/\/trivia\/host\/LAND-/, {
      timeout: 10_000,
    });

    // Extract the room code from the URL.
    const roomUrl = page.url();
    const code = roomUrl.split("/").at(-1);
    expect(code).toMatch(/^LAND-/);

    // Open a second browser context (player, unauthenticated).
    const playerContext = await browser.newContext();
    const playerPage = await playerContext.newPage();

    try {
      // Player navigates to the join page with the extracted code.
      await playerPage.goto(`/trivia/play/${code}`);

      // Fill in a name and click Join.
      const nameInput = playerPage.getByLabel(/Your name/i);
      await expect(nameInput).toBeVisible({ timeout: 5_000 });
      await nameInput.fill("Test Player");

      const joinButton = playerPage.getByRole("button", { name: /Join/i });
      await expect(joinButton).toBeVisible({ timeout: 5_000 });
      await joinButton.click();

      // After join, a welcome view should render.
      // Look for text that indicates the player is in the game:
      // "Welcome", "Watch the big screen", or a phase indicator.
      const welcomeView = playerPage.getByText(
        /Welcome|Watch the big screen|Phase:/
      );
      await expect(welcomeView).toBeVisible({ timeout: 5_000 });
    } finally {
      // Clean up the player context.
      await playerContext.close();
    }
  });
});
