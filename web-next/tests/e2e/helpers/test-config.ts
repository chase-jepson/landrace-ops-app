/**
 * Shared E2E test configuration.
 *
 * The values here are the contract between `scripts/seed_e2e_fixtures.py`
 * (Python seed) and the Playwright specs (TypeScript). If you rename the
 * test user or course slug, update both sides in the same commit.
 */

export const E2E_USER_EMAIL = "e2e-test@landraceops.com";

/**
 * Sourced from .env.local.sh (locally) or the GitHub Actions secret named
 * `E2E_TEST_USER_PASSWORD` (in CI). Specs that import this value will fail
 * fast with a clear message if the env var is missing — never hardcode the
 * password in spec source.
 */
export const E2E_USER_PASSWORD = (() => {
  const value = process.env.E2E_TEST_USER_PASSWORD;
  if (!value) {
    throw new Error(
      "E2E_TEST_USER_PASSWORD is required. Run `source .env.local.sh` or set it in CI."
    );
  }
  return value;
})();

export const E2E_COURSE_SLUG = "__e2e__";
export const E2E_LESSON_SLUG = "test-lesson";

/**
 * Tests run against the local dev server by default; the dev server is
 * pre-configured to hit prod Supabase + prod Railway API. CI may override
 * via `E2E_BASE_URL` (e.g. https://landraceops.com).
 */
export const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
