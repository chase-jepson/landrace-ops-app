import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ThemeProvider } from "../../lib/theme";

// Mock sonner since it's a client-only portal mount
vi.mock("sonner", () => ({
  Toaster: () => <div data-testid="toaster" />,
  toast: Object.assign(() => {}, { success: () => {}, error: () => {} })
}));

// Mock next/link
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={typeof href === "string" ? href : "#"} {...rest}>{children}</a>
  )
}));

// Mock supabase-server so AppShell's async auth check doesn't hit real network/env.
// AppShell uses just auth.getUser, but AdminTopBarSlot (also rendered server-side
// in the topbar) also calls .from('user_profiles').select(...).eq(...).maybeSingle()
// to gate admin chrome. Stub both surfaces so the test mock is complete.
const getUserMock = vi.fn();
vi.mock("../../lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    auth: { getUser: getUserMock },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: null }),
        }),
      }),
    }),
  }))
}));

// AdminBreadcrumbsSlot + AdminAlertsSlot are async server components
// embedded in AppShell's topbar (Phase 33.x option-A). Each does its own
// server-side admin gate + renders Breadcrumbs/AlertsPill. Mock them out —
// these tests focus on the AppShell shape, not the admin slot's behavior.
vi.mock("../../components/admin-topbar-slot", () => ({
  AdminBreadcrumbsSlot: () => null,
  AdminAlertsSlot: () => null,
}));

// Mock feature-flags so getVisibleNavHrefs sees every public nav item as
// enabled. The 30.1 flag-gated filter (Market Scan + Curated Catalog) would
// otherwise hide those entries from anonymous viewers and break the
// "sidebar contains 3 product nav links" assertion below.
vi.mock("../../lib/feature-flags", () => ({
  isFeatureEnabled: vi.fn(async () => true),
}));

// #349 mounts the async <Footer> (server component with its own data deps)
// inside AppShell. Stub it here: AppShell's chrome is what these tests assert;
// the footer has its own coverage in footer.test.tsx. Without this, the nested
// async server component suspends in jsdom and AppShell renders empty.
vi.mock("../../components/footer", () => ({
  Footer: () => null,
}));

import { AppShell } from "../../components/ui/app-shell";

async function renderShell(children: React.ReactNode) {
  const jsx = await AppShell({ children });
  return render(<ThemeProvider initialTheme="mint-dark">{jsx}</ThemeProvider>);
}

describe("AppShell primitive", () => {
  beforeEach(() => {
    getUserMock.mockReset();
    // Default: anonymous, avoids SignOutButton rendering in layout tests
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
  });

  it("renders sidebar + topbar + main + Toaster", async () => {
    await renderShell(<p>page-content</p>);
    expect(screen.getByText("page-content")).toBeDefined();
    expect(screen.getByRole("navigation", { name: "Primary" })).toBeDefined();
    expect(screen.getByTestId("toaster")).toBeDefined();
  });

  it("sidebar contains 3 product nav entries (Sales Tools delisted 29-14)", async () => {
    await renderShell(<p>x</p>);
    expect(screen.getByRole("link", { name: "Curated Catalog" })).toBeDefined();
    // Market Scan and Operations Academy both have children (Directory + My
    // Reports / Courses + manage subpages), so the sidebar renders them as
    // expandable buttons rather than flat links.
    expect(screen.getByRole("button", { name: /Market Scan/ })).toBeDefined();
    expect(screen.getByRole("button", { name: /Operations Academy/ })).toBeDefined();
    expect(screen.queryByRole("link", { name: "Sales Tools" })).toBeNull();
  });

  it("sidebar is 240px wide (w-60)", async () => {
    const { container } = await renderShell(<p>x</p>);
    const aside = container.querySelector("aside");
    expect(aside?.className).toContain("w-60");
  });

  it("topbar does NOT embed ThemeToggle (Plan 29-13: theme-switching lives on /profile only)", async () => {
    await renderShell(<p>x</p>);
    expect(screen.queryByRole("button", { name: /Change theme/ })).toBeNull();
  });

  it("topbar shows Sign in link when anonymous (Plan 29-13)", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    await renderShell(<p>x</p>);
    expect(screen.getByRole("link", { name: /sign in/i })).toBeDefined();
  });

  it("topbar hides Sign in link when authed", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "00000000-0000-0000-0000-000000000001",
          email: "chase@example.com"
        }
      },
      error: null
    });
    await renderShell(<p>x</p>);
    expect(screen.queryByRole("link", { name: /sign in/i })).toBeNull();
  });

  it("main has max-w-[1600px]", async () => {
    const { container } = await renderShell(<p>x</p>);
    const main = container.querySelector("main");
    expect(main?.className).toContain("max-w-[1600px]");
  });

  it("source mounts Toaster exactly once", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../components/ui/app-shell.tsx"),
      "utf8"
    );
    const toasterMounts = src.match(/<Toaster\s*\/>/g);
    expect(toasterMounts?.length).toBe(1);
  });

  // Plan 29-13: topbar swaps to a user-menu trigger (View Profile + Sign Out)
  // for authed users. Sign Out is inside the dropdown, not visible until
  // the menu is opened.
  it("renders user-menu trigger when supabase.auth.getUser() returns a user", async () => {
    getUserMock.mockResolvedValue({
      data: {
        user: {
          id: "00000000-0000-0000-0000-000000000001",
          email: "chase@example.com"
        }
      },
      error: null
    });
    await renderShell(<p>x</p>);
    expect(screen.getByRole("button", { name: /open user menu/i })).toBeDefined();
    // Sign Out only appears inside the opened dropdown, not in the resting topbar.
    expect(screen.queryByRole("button", { name: /^sign out$/i })).toBeNull();
  });

  it("omits user-menu trigger when supabase.auth.getUser() returns null", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    await renderShell(<p>x</p>);
    expect(screen.queryByRole("button", { name: /open user menu/i })).toBeNull();
  });

  it("renders as anonymous when supabase.auth.getUser() throws (missing env)", async () => {
    getUserMock.mockRejectedValue(new Error("Missing NEXT_PUBLIC_SUPABASE_URL"));
    await renderShell(<p>x</p>);
    expect(screen.queryByRole("button", { name: /open user menu/i })).toBeNull();
    expect(screen.getByRole("link", { name: /sign in/i })).toBeDefined();
  });
});

// Phase 29.1-03: mobile nav drawer + hamburger + safe-area padding.
// These assertions walk the DOM directly so we cover className shape without
// emulating a real viewport.
describe("AppShell mobile nav drawer (Phase 29.1-03)", () => {
  beforeEach(() => {
    getUserMock.mockReset();
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
  });

  it("renders hamburger button with aria-label and md:hidden + 44x44 hit area", async () => {
    const { container } = await renderShell(<p>x</p>);
    const hamb = container.querySelector(
      'button[aria-label="Open navigation"]'
    ) as HTMLButtonElement | null;
    expect(hamb).toBeTruthy();
    expect(hamb!.className).toMatch(/md:hidden/);
    expect(hamb!.className).toMatch(/h-11/);
    expect(hamb!.className).toMatch(/w-11/);
  });

  it("<main> has new px-4 py-6 md:px-10 md:py-10 padding and safe-area-inset bottom", async () => {
    const { container } = await renderShell(<p>x</p>);
    const main = container.querySelector("main") as HTMLElement;
    expect(main).toBeTruthy();
    expect(main.className).toMatch(/px-4/);
    expect(main.className).toMatch(/py-6/);
    expect(main.className).toMatch(/md:px-10/);
    expect(main.className).toMatch(/md:py-10/);
    // Plan 29.1-07 (Gate 1 issue 6): floor bumped 1.5rem → 2.5rem so
    // content clears the iOS home-indicator / rounded screen corners
    // on devices where env(safe-area-inset-bottom) resolves to 0.
    expect(main.className).toMatch(
      /pb-\[max\(env\(safe-area-inset-bottom\),2\.5rem\)\]/
    );
  });

  it("desktop <aside> sidebar still has 'hidden md:flex' (D-04 preservation)", async () => {
    const { container } = await renderShell(<p>x</p>);
    const aside = container.querySelector("aside") as HTMLElement;
    expect(aside).toBeTruthy();
    expect(aside.className).toMatch(/hidden/);
    expect(aside.className).toMatch(/md:flex/);
  });
});
