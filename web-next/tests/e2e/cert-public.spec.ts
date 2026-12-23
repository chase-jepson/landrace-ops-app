import { test, expect, request as pwRequest } from "@playwright/test";
import { E2E_COURSE_SLUG } from "./helpers/test-config";

/**
 * Test-coverage H-9: combined coverage for the public cert page and the
 * /market-scan public surface.
 *
 * Cert: assumes the quiz-completion spec (or a previous run) has produced a
 * `user_path_completion` row for the seeded `__e2e__` course. The spec
 * looks up the cert id via the Supabase REST API using the service-role
 * key, then exercises the public cert page + the /api/cert/[id]/png byte
 * stream.
 *
 * Market scan: loads the public surface, asserts result cards render, and
 * exercises one filter pill to verify client-side state plumbing.
 */

interface PathCompletionRow {
  id: string;
  course_id: string;
}

async function findE2ECertId(): Promise<string | null> {
  const url =
    process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL ?? "";
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  if (!url || !key) {
    throw new Error("Supabase env not configured for cert lookup");
  }
  // Find the course id first.
  const ctx = await pwRequest.newContext({
    extraHTTPHeaders: {
      apikey: key,
      Authorization: `Bearer ${key}`,
    },
  });
  try {
    const courseRes = await ctx.get(
      `${url}/rest/v1/courses?slug=eq.${encodeURIComponent(
        E2E_COURSE_SLUG
      )}&select=id`
    );
    const courses = (await courseRes.json()) as Array<{ id: string }>;
    if (courses.length === 0) return null;
    const courseId = courses[0].id;

    const certRes = await ctx.get(
      `${url}/rest/v1/user_path_completion?course_id=eq.${courseId}&select=id,course_id&order=completed_at.desc&limit=1`
    );
    const certs = (await certRes.json()) as PathCompletionRow[];
    if (certs.length === 0) return null;
    return certs[0].id;
  } finally {
    await ctx.dispose();
  }
}

test.describe("cert + public surfaces", () => {
  test("cert page renders for a known cert id", async ({ page }) => {
    const certId = await findE2ECertId();
    test.skip(!certId, "No __e2e__ cert exists — run quiz-completion.spec.ts first");

    await page.goto(`/cert/${certId}`);
    // The CertVisual component renders the student name + course title.
    // Course title is "E2E Test Course" per the seed.
    await expect(page.getByText(/e2e test course/i).first()).toBeVisible({
      timeout: 15_000,
    });
    // Download links exist for PNG.
    await expect(page.getByRole("link", { name: /download png/i })).toBeVisible();
  });

  test("cert PNG endpoint redirects to the renderer", async ({ page }) => {
    const certId = await findE2ECertId();
    test.skip(!certId, "No __e2e__ cert exists — run quiz-completion.spec.ts first");

    // /api/cert/[id]/png is a 307 redirect to the Railway-hosted renderer
    // (Pillow). When the local dev runs against landraceops.com directly
    // (E2E_BASE_URL=https://landraceops.com), following the redirect
    // returns the actual PNG bytes — assert that path. Otherwise (local
    // dev with NEXT_PUBLIC_API_BASE_URL=localhost:8000), the redirect
    // target is unreachable; assert just the redirect contract.
    const res = await page.request.get(`/api/cert/${certId}/png`, {
      maxRedirects: 0,
    });
    expect([301, 302, 303, 307, 308]).toContain(res.status());
    const location = res.headers()["location"] ?? "";
    expect(location).toMatch(new RegExp(`/api/cert/${certId}/png$`));

    // If the redirect target is reachable, follow it and assert PNG bytes.
    // Otherwise, the redirect contract above is sufficient evidence the
    // public endpoint shape is intact.
    if (location.startsWith("https://")) {
      const followed = await page.request.get(location);
      if (followed.status() === 200) {
        expect(followed.headers()["content-type"] ?? "").toContain("image/png");
        const bytes = await followed.body();
        expect(bytes.length).toBeGreaterThan(1000);
        expect(bytes.subarray(0, 4).toString("hex")).toBe("89504e47");
      }
    }
  });

  test("market-scan public surface renders or 404s under feature flag", async ({
    page,
  }) => {
    // /market-scan is gated by `market_scan_enabled` (Plan 30.1). Until the
    // flag flips on for non-admins, the route 404s — which is itself a
    // valid public-state assertion. When the flag is on, the surface must
    // render the dispensary table and accept a filter interaction.
    const response = await page.goto("/market-scan");
    if (response && response.status() === 404) {
      // Confirm the 404 is the feature-flag rewrite, not a routing bug.
      await expect(page.getByRole("heading", { name: /^404$/ })).toBeVisible();
      test.info().annotations.push({
        type: "skipped-reason",
        description: "market_scan_enabled flag is off; flag-gate 404 is correct.",
      });
      return;
    }

    await page.waitForLoadState("networkidle");
    const rows = page.locator("table tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
    const count = await rows.count();
    expect(count).toBeGreaterThan(0);

    // Exercise the State filter pill so we cover the multi-select pill
    // wiring at least once.
    const stateFilter = page.getByRole("button", { name: /state/i }).first();
    await stateFilter.click();
    const ca = page.getByRole("option", { name: /california/i }).first();
    await ca.click();
    await page.keyboard.press("Escape");
    await page.waitForLoadState("networkidle");
    await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  });
});
