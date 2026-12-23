import { defineConfig, devices } from "@playwright/test";

const VIEWPORTS = [
  { name: "iphone", viewport: { width: 375, height: 812 } },
  { name: "ipad", viewport: { width: 768, height: 1024 } },
] as const;

const THEMES = ["mint-dark", "orange-dark", "forest-light", "navy-light"] as const;

// Visual specs (filter-sheet, nav-drawer, routes) run across the full
// 8-cell theme x viewport matrix. Functional specs (auth, quiz, cert,
// market-scan) only need to run once — putting them in the matrix
// would 8x the work and slow CI for no signal gain. Listed here so we
// can `testIgnore` them on the visual projects and `testMatch` them on
// the dedicated `functional` project below.
const FUNCTIONAL_SPECS: string[] = [
  "**/auth-signin.spec.ts",
  "**/auth-signup.spec.ts",
  "**/auth-recovery.spec.ts",
  "**/quiz-completion.spec.ts",
  "**/cert-public.spec.ts",
  // Phase 5 behavioral flow specs — run once in the functional project,
  // not across the 8-cell theme × viewport visual matrix.
  "**/curated-catalog.spec.ts",
  "**/market-scan-wizard.spec.ts",
  "**/auth-protected-routes.spec.ts",
  "**/org-admin-invite.spec.ts",
];

const E2E_BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
// When pointing at a remote target (CI smoke against landraceops.com), do
// not boot the local dev server. Keep webServer auto-spawn for local + the
// default localhost case so `npx playwright test` "just works".
const isLocalTarget = E2E_BASE_URL.includes("localhost");

export default defineConfig({
  testDir: "./tests/e2e",
  snapshotDir: "./tests/e2e/__screenshots__",
  // Pin a stable snapshot path so all 8 projects write into the same baseline
  // tree (no platform-name segment that would explode the matrix).
  snapshotPathTemplate: "{snapshotDir}/{projectName}/{testFilePath}/{arg}{ext}",
  fullyParallel: true,
  retries: 0,
  // The functional suite shares a single fixture user + `__e2e__` course;
  // running specs in parallel across files races on that shared state
  // (auth-recovery rotates the password mid-flight, quiz-completion writes
  // user_progress). Detect a functional-only run via the --project flag
  // and pin workers to 1 in that case. Visual matrix runs keep 4 workers
  // because each project is isolated by theme cookie.
  workers: process.argv.some((a) => a.includes("functional")) ? 1 : 4,
  reporter: [["list"], ["html", { open: "never" }]],
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.01,
      animations: "disabled",
    },
  },
  use: {
    baseURL: E2E_BASE_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    // Visual matrix: 4 themes x 2 viewports = 8 projects. Functional specs
    // are excluded so they don't run 8 times.
    ...VIEWPORTS.flatMap((vp) =>
      THEMES.map((theme) => ({
        name: `${vp.name}-${theme}`,
        testIgnore: FUNCTIONAL_SPECS,
        use: {
          ...devices["Desktop Chrome"],
          viewport: vp.viewport,
          storageState: {
            cookies: [
              {
                name: "canna_theme",
                value: theme,
                domain: "localhost",
                path: "/",
                expires: -1,
                httpOnly: false,
                secure: false,
                sameSite: "Lax" as const,
              },
            ],
            origins: [],
          },
        },
      })),
    ),
    // Functional project: one viewport, one theme. Tests don't depend on
    // theme so we pin to mint-dark (the prod default) and the iPhone
    // viewport (matches the smallest supported screen). Functional specs
    // share the persistent E2E test user (`e2e-test@landraceops.com`) +
    // the `__e2e__` course fixtures, so they cannot run in parallel
    // without racing on shared state (auth-recovery rotates the password
    // mid-flight, quiz-completion writes user_progress, etc.). Pin to a
    // single worker for the functional project specifically.
    {
      name: "functional",
      testMatch: FUNCTIONAL_SPECS,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 375, height: 812 },
      },
    },
  ],
  webServer: isLocalTarget
    ? {
        command: "npm run dev",
        url: "http://localhost:3000",
        timeout: 120_000,
        reuseExistingServer: !process.env.CI,
      }
    : undefined,
});
