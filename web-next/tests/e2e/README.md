# E2E Playwright tests

Two suites live here:

| Suite | Purpose | Project | Workers |
|-------|---------|---------|---------|
| Visual matrix | Snapshot + a11y assertions across 4 themes x 2 viewports | `iphone-*`, `ipad-*` | 4 |
| Functional   | Auth, quiz completion, cert + market-scan public surfaces  | `functional` | 1 |

The visual matrix runs the existing `routes.spec.ts`, `nav-drawer.spec.ts`, and `filter-sheet.spec.ts` snapshot specs across every theme. The functional suite runs the auth / quiz / cert specs added for test-coverage H-9.

## Running

```bash
source .env.local.sh                       # required for Supabase env
cd web-next

# Run only the functional suite (fast, ~50s):
npx playwright test --project=functional

# Run only the visual matrix:
npx playwright test --project=iphone-mint-dark   # (or any theme/viewport)

# Run everything:
npx playwright test
```

The dev server boots automatically via Playwright's `webServer` config when `E2E_BASE_URL` points at `localhost`.

The visual matrix has no committed baselines. Create your own with `npm run test:e2e:update`.

## Required environment

Set these in `.env.local.sh`:

- `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` — admin API for seed + OTP retrieval.
- `SUPABASE_POOLER_URL` — direct Postgres for course/lesson upserts (asyncpg, statement_cache_size=0).
- `E2E_TEST_USER_PASSWORD` — password for the persistent fixture user.

## Fixtures

`scripts/seed_e2e_fixtures.py` is idempotent. Run it once to provision everything; re-run it any time you suspect drift (it also restores the canonical password if the auth-recovery spec leaves the fixture user in a TEMP state):

```bash
python scripts/seed_e2e_fixtures.py
python scripts/seed_e2e_fixtures.py --verify   # inspect without writing
```

What it seeds in your Supabase project:

1. The persistent test user `e2e-test@landraceops.com` (password = `E2E_TEST_USER_PASSWORD`, email auto-confirmed).
2. The `__e2e__` course + `test-lesson` lesson with 3 quiz questions (every correct answer is option A / `correct_index = 0`).
3. A `user_course_access` row granting the test user access to `__e2e__`.
4. A `user_profiles` row so the cert page joins cleanly.

The `__e2e__` slug starts with `__` so the Supabase user-facing course listings (`listCoursesWithStats`, the pricing page) filter it out via `not("slug", "like", "\\_\\_%")`. Direct slug routes still resolve, so Playwright can hit `/operations-academy/__e2e__/test-lesson/section-quiz` and the cert renders normally.

## Why workers=1 for functional?

The functional specs share a single fixture user + course. Running them in parallel races on shared state — auth-recovery rotates the password mid-flight, quiz-completion writes `user_progress`, and so on. The config detects a `--project=functional` invocation and pins workers to 1. The visual matrix is unaffected (each theme/viewport project is isolated by cookie).

## Cleanup

The signup spec creates a fresh `e2e-signup-<uuid>@landraceops.com` per run and deletes it in a `finally` block via the Supabase admin API. If a run is killed mid-test the cleanup hook may not fire; re-run the suite or run this one-liner to sweep:

```bash
python scripts/seed_e2e_fixtures.py --verify   # confirms fixture user only
# orphan signup users land in auth.users with the e2e-signup- prefix
```

## Adding a new functional spec

1. Add the file under `web-next/tests/e2e/` with a `*.spec.ts` extension.
2. Add the path glob to `FUNCTIONAL_SPECS` in `playwright.config.ts` so it (a) runs only on the `functional` project and (b) is excluded from the visual matrix.
3. Use `helpers/auth.ts` for signin and `helpers/admin.ts` for any service-role operations.
