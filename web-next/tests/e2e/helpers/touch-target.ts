import { expect, type Page } from "@playwright/test";

const TOUCH_TARGET_MIN = 44;
const INTERACTIVE_SELECTOR =
  'a:not([data-skip-touch-target] a), button, [role="button"], input:not([type="hidden"]), select, textarea, [role="link"], [role="checkbox"], [role="radio"], [role="tab"], [role="menuitem"]';

export async function assertTouchTargets(page: Page): Promise<void> {
  const elements = await page.locator(INTERACTIVE_SELECTOR).all();
  const failures: string[] = [];
  for (const el of elements) {
    if (!(await el.isVisible())) continue;

    // Filter out false positives:
    // 1. Next.js dev-tools overlay — only appears under `npm run dev`; not in prod.
    // 2. Inline text links inside paragraphs — per Apple HIG, inline links may be
    //    smaller than 44px because they sit in flowing text (not standalone CTAs).
    const isDevOnlyNoise = await el.evaluate((node) => {
      const label = node.getAttribute("aria-label") ?? "";
      return label.toLowerCase().includes("next.js dev tools");
    });
    if (isDevOnlyNoise) continue;

    const isInlineTextLink = await el.evaluate((node) => {
      // Exempt <a> that sits inside a <p>, <li>, <span>, or a heading — these are
      // inline links in running text, not standalone tap targets.
      if (node.tagName !== "A") return false;
      let parent = node.parentElement;
      while (parent) {
        const tag = parent.tagName;
        if (tag === "P" || tag === "LI" || tag === "H1" || tag === "H2" || tag === "H3" ||
            tag === "H4" || tag === "H5" || tag === "H6") {
          return true;
        }
        parent = parent.parentElement;
      }
      return false;
    });
    if (isInlineTextLink) continue;

    const box = await el.boundingBox();
    if (!box) continue;
    if (box.width < TOUCH_TARGET_MIN || box.height < TOUCH_TARGET_MIN) {
      const label =
        (await el.getAttribute("aria-label")) ??
        (await el.textContent())?.slice(0, 40) ??
        (await el.evaluate((node) => node.tagName));
      failures.push(`${label} → ${box.width.toFixed(0)}×${box.height.toFixed(0)}px`);
    }
  }
  expect(failures, `Touch targets below 44px:\n${failures.join("\n")}`).toEqual([]);
}
