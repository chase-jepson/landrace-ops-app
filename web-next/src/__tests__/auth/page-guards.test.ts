// Every protected page must check access itself, not only in a layout or in
// middleware. Next.js can render a page without its layout (client navigation
// requests skip layouts the browser already has), and middleware has had
// several bypass advisories.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const DENIED = "DENIED_BY_GUARD";

const { requireAdmin, requireFeature, requireUser, dataAccess } = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  requireFeature: vi.fn(),
  requireUser: vi.fn(),
  dataAccess: vi.fn()
}));

vi.mock("@/lib/admin/auth", () => ({ requireAdmin }));
vi.mock("@/lib/auth/require-feature", () => ({ requireFeature }));
vi.mock("@/lib/auth/require-user", () => ({ requireUser }));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => {
    dataAccess();
    throw new Error("page read data before its access check");
  }
}));
vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: () => {
    dataAccess();
    throw new Error("page read data before its access check");
  }
}));

type Page = (props: {
  params: Promise<Record<string, string>>;
  searchParams: Promise<Record<string, string>>;
}) => unknown;

const WEB_ROOT = process.cwd();
const ADMIN_ROOT = join(WEB_ROOT, "app/(admin)/admin");

const adminPages = readdirSync(ADMIN_ROOT, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith("page.tsx"))
  .sort();

async function renderPage(file: string): Promise<void> {
  const { default: page } = (await import(/* @vite-ignore */ file)) as { default: Page };
  await page({
    params: Promise.resolve({ id: "x", code: "x" }),
    searchParams: Promise.resolve({})
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const guard of [requireAdmin, requireFeature, requireUser]) {
    guard.mockRejectedValue(new Error(DENIED));
  }
  vi.stubGlobal("fetch", dataAccess);
});

describe("admin pages check for an admin themselves", () => {
  it("finds the admin pages", () => {
    expect(adminPages.length).toBeGreaterThan(15);
  });

  it.each(adminPages)("%s", async (file) => {
    await expect(renderPage(join(ADMIN_ROOT, file))).rejects.toThrow(DENIED);
    expect(requireAdmin).toHaveBeenCalledOnce();
    expect(dataAccess).not.toHaveBeenCalled();
  });
});

describe("pages behind a feature flag check the flag themselves", () => {
  it.each([
    ["market-scan/page.tsx", "market_scan_enabled"],
    ["market-scan/my-reports/page.tsx", "market_scan_enabled"],
    ["market-scan/processing/[id]/page.tsx", "market_scan_enabled"],
    ["market-scan/report/[id]/page.tsx", "market_scan_enabled"],
    ["curated-catalog/page.tsx", "curated_catalog_enabled"],
    ["trivia/page.tsx", "trivia_enabled"],
    ["trivia/host/new/page.tsx", "trivia_enabled"],
    ["trivia/host/[code]/page.tsx", "trivia_enabled"]
  ])("%s", async (file, flag) => {
    await expect(renderPage(join(WEB_ROOT, "app", file))).rejects.toThrow(DENIED);
    expect(requireFeature).toHaveBeenCalledWith(flag);
    expect(dataAccess).not.toHaveBeenCalled();
  });
});
