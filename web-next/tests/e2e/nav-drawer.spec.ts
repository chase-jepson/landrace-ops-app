import { test, expect } from "@playwright/test";

/** Phase 29.1 (MOB-02 / MOB-03 / MOB-04): hamburger -> drawer interaction smoke.
 *  Runs on every project; gates iPhone-only assertions by project name. */

test("hamburger visibility — visible on iPhone, hidden on iPad", async ({ page }, testInfo) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  const hamburger = page.getByRole("button", { name: "Open navigation" });
  if (testInfo.project.name.startsWith("iphone-")) {
    await expect(hamburger).toBeVisible();
    // MOB-14: hamburger must meet 44px touch-target floor on iPhone.
    const box = await hamburger.boundingBox();
    expect(box, "hamburger bounding box").not.toBeNull();
    expect(box!.width).toBeGreaterThanOrEqual(44);
    expect(box!.height).toBeGreaterThanOrEqual(44);
  } else {
    // ipad-* (768px) is at the md breakpoint — hamburger has md:hidden so should NOT be visible.
    await expect(hamburger).toBeHidden();
  }
});

test("hamburger opens left-side drawer with NAV_ITEMS — iPhone only", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("iphone-"), "mobile-only interaction");

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Open navigation" }).click();

  // Drawer should be open — Radix sets data-state=open on the Content element.
  const drawer = page.locator('[role="dialog"]');
  await expect(drawer).toBeVisible();

  // Drawer content includes the 3 NAV_ITEMS labels.
  await expect(drawer.getByRole("link", { name: "Curated Catalog" })).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Market Scan" })).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Operations Academy" })).toBeVisible();
});

test("auto-close — tapping a nav link closes the drawer + URL changes (D-03)", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("iphone-"), "mobile-only interaction");

  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.getByRole("button", { name: "Open navigation" }).click();

  const drawer = page.locator('[role="dialog"]');
  await expect(drawer).toBeVisible();

  // Tap the Market Scan link inside the drawer
  await drawer.getByRole("link", { name: "Market Scan" }).click();

  // URL should change to /market-scan
  await expect(page).toHaveURL(/\/market-scan/);

  // Drawer should be hidden (overlay torn down by DrawerClose firing onOpenChange(false))
  await expect(drawer).toBeHidden();
});

test("desktop sidebar — visible on iPad, regression guard for D-04", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("ipad-"), "desktop-only");

  await page.goto("/");
  await page.waitForLoadState("networkidle");

  // The desktop sidebar is the <aside> with hidden md:flex; at 768px it should be visible.
  const aside = page.locator("aside").first();
  await expect(aside).toBeVisible();

  // And it should contain the NAV_ITEMS links (rendered by SidebarNav).
  await expect(aside.getByRole("link", { name: "Curated Catalog" })).toBeVisible();
});
