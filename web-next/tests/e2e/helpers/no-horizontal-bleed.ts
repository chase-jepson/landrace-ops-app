import { expect, type Page } from "@playwright/test";

export async function assertNoHorizontalBleed(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const docWidth = document.documentElement.scrollWidth;
    const clientWidth = document.documentElement.clientWidth;
    return docWidth - clientWidth;
  });
  expect(overflow, "Horizontal overflow detected").toBeLessThanOrEqual(1);
}
