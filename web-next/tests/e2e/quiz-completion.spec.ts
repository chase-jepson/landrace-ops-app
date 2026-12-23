import { test, expect } from "@playwright/test";
import { E2E_COURSE_SLUG, E2E_LESSON_SLUG } from "./helpers/test-config";
import { signInAsTestUser } from "./helpers/auth";

/**
 * Test-coverage H-9: end-to-end quiz completion against the seeded
 * `__e2e__/test-lesson` fixture. Every question's correct answer is
 * option A (correct_index = 0), so the spec just clicks the first option
 * each time, submits, advances, and asserts the result screen.
 */

test.describe("quiz-completion", () => {
  test("completes the section quiz by picking option A every time", async ({
    page,
  }) => {
    await signInAsTestUser(page);

    // Navigate directly to the section quiz. The course/lesson slugs
    // start with `__` so they are filtered out of public listings, but
    // direct slug routes still resolve.
    await page.goto(
      `/operations-academy/${E2E_COURSE_SLUG}/${E2E_LESSON_SLUG}/section-quiz`
    );

    // Section quiz renders 5 questions max but our pool has only 3, so
    // sampleQuestions returns the entire pool of 3.
    const TOTAL = 3;

    for (let i = 0; i < TOTAL; i++) {
      // Wait for the i-th question card to render. The radio inputs are
      // visually hidden but discoverable by their `name` attribute. We
      // pick the first <label> that wraps a radio (option A).
      const optionA = page.locator("fieldset label").first();
      await expect(optionA).toBeVisible({ timeout: 10_000 });
      await optionA.click();

      // Advance. Last question shows "See your score"; intermediate ones
      // show "Next question".
      const advanceLabel = i === TOTAL - 1 ? /see your score/i : /next question/i;
      await page.getByRole("button", { name: advanceLabel }).click();
    }

    // Result screen: tier should be "Mastered" because all answers are
    // correct (>= 80%).
    await expect(page.getByText(/^mastered$/i)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(new RegExp(`${TOTAL} of ${TOTAL} correct`, "i"))).toBeVisible();

    // The result screen shows only after the attempt is saved.
  });
});
