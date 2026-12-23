import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactElement } from "react";

// Mock next/headers with a controllable headers map so we can simulate middleware output.
const headerStore = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (key: string) => headerStore.get(key.toLowerCase()) ?? null
  })
}));

// Mock next/font/local, next/font requires the Next.js build pipeline; stub returns
// objects with a `.variable` class name (mirrors the real shape consumed by `layout.tsx`).
vi.mock("next/font/local", () => ({
  default: ({ variable }: { variable: string }) => ({ variable: `stub${variable}` })
}));

// Side-effect CSS import, no-op in vitest.
vi.mock("../../app/globals.css", () => ({}));

// AppShell is an async server component that calls supabase.auth.getUser; mock as a
// transparent wrapper so this layout test focuses on data-theme stamping only.
vi.mock("../../components/ui/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>
}));

describe("app/layout.tsx, SSR data-theme stamping", () => {
  beforeEach(() => headerStore.clear());

  it('stamps <html data-theme="mint-dark"> when x-canna-theme header absent', async () => {
    const { default: RootLayout } = await import("../../app/layout");
    const element = (await RootLayout({ children: <div>hi</div> })) as ReactElement;
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('data-theme="mint-dark"');
  });

  it('stamps <html data-theme="orange-dark"> when x-canna-theme: orange-dark', async () => {
    headerStore.set("x-canna-theme", "orange-dark");
    const { default: RootLayout } = await import("../../app/layout");
    const element = (await RootLayout({ children: <div>hi</div> })) as ReactElement;
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('data-theme="orange-dark"');
  });

  it("wraps children so they render through (ThemeProvider is a transparent context Provider)", async () => {
    const { default: RootLayout } = await import("../../app/layout");
    const element = (await RootLayout({ children: <div data-testid="child">hi</div> })) as ReactElement;
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('data-testid="child"');
  });

  it("falls back to mint-dark when x-canna-theme holds an invalid theme", async () => {
    headerStore.set("x-canna-theme", "hot-pink");
    const { default: RootLayout } = await import("../../app/layout");
    const element = (await RootLayout({ children: <div>hi</div> })) as ReactElement;
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('data-theme="mint-dark"');
  });

  // Phase 3.6 a11y C-1: <html lang> attribute is required for screen readers
  // to choose the right pronunciation engine (WCAG SC 3.1.1). When Plan 30+
  // ships Spanish lessons, this test will fail and force the developer to
  // either bump the locale or wire it from a request header.
  it('stamps <html lang="en"> on every render', async () => {
    const { default: RootLayout } = await import("../../app/layout");
    const element = (await RootLayout({ children: <div>hi</div> })) as ReactElement;
    const rendered = renderToStaticMarkup(element);
    expect(rendered).toContain('lang="en"');
  });
});
