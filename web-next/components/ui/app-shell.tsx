import type { ReactElement, ReactNode } from "react";
import { Menu } from "lucide-react";
import { cn } from "@/lib/cn";
import { createServerClient } from "@/lib/supabase-server";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toast";
import {
  DrawerTrigger,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerBody,
  DrawerClose,
} from "@/components/ui/drawer";
import { MobileNavDrawer } from "@/components/mobile-nav-drawer";
import { UserMenu } from "@/components/user-menu";
import { SidebarNav } from "@/components/sidebar-nav";
import { ALL_NAV_ITEMS } from "@/components/sidebar-nav-data";
import { getVisibleNavHrefs } from "@/components/sidebar-nav-server";
import { MobileNavList } from "@/components/mobile-nav-list";
import { LogoMark } from "@/components/brand/logo-mark";
import { PageTitle } from "@/components/ui/page-title";
import { AdminBreadcrumbsSlot, AdminAlertsSlot } from "@/components/admin-topbar-slot";
import { Footer } from "@/components/footer";

interface AppShellProps {
  children: ReactNode;
  className?: string;
}

export async function AppShell({ children, className }: AppShellProps): Promise<ReactElement> {
  let isAuthed = false;
  try {
    const supabase = await createServerClient();
    const { data } = await supabase.auth.getUser();
    isAuthed = !!data?.user;
  } catch {
    // Missing env vars (preview deploy without secrets), render as anonymous.
    isAuthed = false;
  }

  // Phase 30.1-04 OAR-11: compute visible nav items once and share with
  // both the desktop sidebar and the mobile drawer so they stay in sync.
  // Kept in its own try/catch so a flag-table failure cannot flip the
  // auth state observed above (and keeps the existing AppShell tests, which
  // mock only `auth.getUser`, passing without restating the whole layer).
  let visibleHrefs: string[] = ALL_NAV_ITEMS.map((i) => i.href);
  try {
    visibleHrefs = await getVisibleNavHrefs();
  } catch {
    // Default-allow: render the full nav set if flag/profile lookup fails.
  }

  return (
    <div className={cn("relative flex min-h-screen bg-bg-base text-text-primary", className)}>
      {/* Phase 3.6 a11y H-1: skip-to-content link, the first focusable element
          on every page. Keyboard users hit Tab once and land here, then Enter
          to jump past the sidebar/topbar straight to <main>. Visually hidden
          until focused (sr-only -> focus:not-sr-only). */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[var(--z-tooltip)] focus:rounded-[var(--radius-input)] focus:bg-bg-elevated focus:px-4 focus:py-2 focus:text-mint focus:outline-2 focus:outline-mint-glow"
      >
        Skip to main content
      </a>
      {/* Plan 29-14 v3: collapsible sidebar. Collapsed = 64px (icon rail);
          hover expands to 240px as an overlay so content doesn't reflow.
          Tailwind group/sidebar lets nested labels react via group-hover.
          Phase 29.1 D-04: preserved verbatim, the mobile drawer renders
          side-by-side with this sidebar; media queries (`hidden md:flex`
          here, `md:hidden` on the hamburger) gate which one is visible. */}
      <aside
        data-app-shell-sidebar
        className={cn(
          "group/sidebar fixed inset-y-0 left-0 z-[var(--z-fixed)] hidden h-screen shrink-0 flex-col",
          "border-r border-sidebar-border bg-sidebar-bg",
          "w-16 hover:w-60 transition-[width] duration-200 ease-out",
          "md:flex print:!hidden"
        )}
      >
        <div className="px-5 pb-5 pt-6">
          <Link
            href="/"
            variant="default"
            className="flex items-center gap-2 text-lg font-medium tracking-tight text-text-primary"
          >
            <LogoMark className="h-6 w-6 shrink-0 text-mint" />
            <span className="sidebar-label whitespace-nowrap">
              Landrace<span className="text-mint">Ops</span>
            </span>
          </Link>
        </div>
        <div className="mx-5 mb-4 border-t border-sidebar-border" />
        <SidebarNav visibleHrefs={visibleHrefs} />
      </aside>

      {/* Spacer matches the collapsed sidebar width so main content sits to
          its right. Expanded state overlays this spacer (z-fixed on sidebar). */}
      <div className="hidden w-16 shrink-0 md:block print:!hidden" aria-hidden="true" />

      {/* Phase 29.1 D-01/D-02/D-03: mobile nav drawer root. <Drawer> wraps
          BOTH the topbar (which hosts the <DrawerTrigger> hamburger) AND
          the <DrawerContent side="left">. Radix Dialog requires Trigger and
          Content to share a common Root. The hamburger is md:hidden, so the
          drawer never fires above md, desktop topbar/main behavior is
          byte-identical to pre-29.1.

          Plan 29.1-07 (Gate 1 issue 4): <MobileNavDrawer> is a client
          wrapper around <Drawer open onOpenChange> that closes the drawer
          on pathname change, not on link tap. Eliminates the ~500ms flash
          of empty scrim over the old page during route transitions. */}
      <MobileNavDrawer>
        <div className="flex min-w-0 flex-1 flex-col">
          <header
            data-app-shell-topbar
            className="sticky top-0 z-[var(--z-sticky)] flex h-14 items-center justify-between gap-4 border-b border-border bg-bg-elevated px-6 print:!hidden"
          >
            {/* Mobile hamburger trigger, hidden at md+ because the desktop
                sidebar is already visible. 44x44 hit target per MOB-14. */}
            <DrawerTrigger asChild>
              <button
                type="button"
                aria-label="Open navigation"
                className="md:hidden inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-input)] text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
            </DrawerTrigger>
            {/* Left cluster: page title + (admin) breadcrumbs trail. The
                breadcrumbs slot self-gates by route + admin status, so
                non-admins and non-/admin pages collapse to just the title. */}
            <div className="flex min-w-0 flex-1 items-center gap-3">
              <PageTitle />
              <AdminBreadcrumbsSlot />
            </div>
            {/* Right cluster: alerts pill (admin-only, every page) +
                user menu / sign-in. */}
            <div className="flex items-center gap-3">
              <AdminAlertsSlot />
              {isAuthed ? (
                <UserMenu />
              ) : (
                <Button asChild variant="primary" size="sm" className="h-11 md:h-8">
                  <Link href="/signin" variant="default">
                    Sign in
                  </Link>
                </Button>
              )}
            </div>
          </header>

          {/* Phase 29.1 D-16/D-17: tightened mobile padding + iOS safe-area-inset.
              Consumes viewport.viewportFit="cover" set in layout.tsx (Plan 29.1-00).
              Plan 29.1-07 (Gate 1 issue 6): bump the floor 1.5rem → 2.5rem so
              content doesn't sit on top of the iOS home-indicator / rounded
              screen corners on devices where env(safe-area-inset-bottom) is 0. */}
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 md:px-10 md:py-10 pb-[max(env(safe-area-inset-bottom),2.5rem)] focus:outline-none print:max-w-none print:px-0 print:py-0 print:pb-0"
          >
            {children}
          </main>
          {/* #349: global footer, site-wide via the shared layout. Lives in the
              scrolling content column (after <main>, outside its padding) so it
              sits at the bottom of every page without affecting sticky elements
              inside page content (e.g. the Academy reader, homepage acts).
              print:!hidden keeps it out of PDF renders. */}
          <div className="print:!hidden">
            <Footer />
          </div>
        </div>

        {/* Mobile nav drawer, side="left" variant is Plan 29.1-01's output.
            md:hidden on the Content is defense-in-depth (PATTERNS.md line 325);
            the real gate is md:hidden on the <DrawerTrigger> button above. */}
        <DrawerContent side="left" className="md:hidden">
          <DrawerHeader>
            <DrawerTitle className="flex items-center gap-2">
              <DrawerClose asChild>
                <Link
                  href="/"
                  variant="default"
                  className="flex items-center gap-2 text-lg font-medium tracking-tight text-text-primary"
                >
                  <LogoMark className="h-6 w-6 shrink-0 text-mint" />
                  <span className="whitespace-nowrap">
                    Landrace<span className="text-mint">Ops</span>
                  </span>
                </Link>
              </DrawerClose>
            </DrawerTitle>
          </DrawerHeader>

          <DrawerBody className="px-3">
            <MobileNavList visibleHrefs={visibleHrefs} />
          </DrawerBody>

          <div className="border-t border-border px-6 py-4">
            {isAuthed ? (
              <UserMenu />
            ) : (
              <DrawerClose asChild>
                <Button asChild variant="primary" size="sm" className="h-11 w-full">
                  <Link href="/signin" variant="default">
                    Sign in
                  </Link>
                </Button>
              </DrawerClose>
            )}
          </div>
        </DrawerContent>
      </MobileNavDrawer>

      <Toaster />
    </div>
  );
}
