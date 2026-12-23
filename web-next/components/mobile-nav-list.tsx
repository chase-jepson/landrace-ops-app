"use client";

import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useState, type ReactElement } from "react";
import { Link } from "@/components/ui/link";
import { ALL_NAV_ITEMS, type NavItem } from "@/components/sidebar-nav-data";
import { cn } from "@/lib/cn";

interface MobileNavListProps {
  visibleHrefs?: string[];
}

/** Phase 29.1 (D-03, D-05, MOB-02/03): the nav list rendered inside the mobile
 *  <Drawer side="left">.
 *
 *  Plan 29.1-07 (Gate 1 issue 4): the former <DrawerClose asChild> wrapper
 *  around each Link has been removed. Closing the drawer synchronously on
 *  link tap left a ~500ms flash of the old page under an empty scrim while
 *  the route transitioned. The parent <MobileNavDrawer> now owns open state
 *  and closes on usePathname() change, links navigate natively, the drawer
 *  animates closed over the NEW page.
 *
 *  Plan 30.1-04 OAR-11: now accepts an optional `visibleHrefs` prop. The
 *  parent server (AppShell) computes visibility once via getVisibleNavHrefs()
 *  and passes the same filtered array to both <SidebarNav> and here so the
 *  desktop and mobile menus stay in sync.
 *
 *  35-punchlist mobile-nav fix: previously rendered only top-level items, so
 *  /admin sub-pages (alerts, users, reports, etc.) were unreachable on
 *  mobile. Now mirrors SidebarNav's recursive NavGroup/NavLink treatment so
 *  every visible href in the tree is tappable. */

function filterVisible(items: NavItem[], visibleHrefs: Set<string>): NavItem[] {
  const out: NavItem[] = [];
  for (const it of items) {
    if (!visibleHrefs.has(it.href)) continue;
    const filteredChildren = it.children ? filterVisible(it.children, visibleHrefs) : undefined;
    out.push({ ...it, children: filteredChildren?.length ? filteredChildren : undefined });
  }
  return out;
}

function isActive(item: NavItem, pathname: string): boolean {
  if (pathname === item.href) return true;
  if (item.exact) return false;
  return pathname.startsWith(`${item.href}/`);
}

interface NavLinkProps {
  item: NavItem;
  pathname: string;
  depth: number;
}

function MobileNavLink({ item, pathname, depth }: NavLinkProps): ReactElement {
  const active = isActive(item, pathname);
  const Icon = item.Icon;
  return (
    <Link
      href={item.href}
      variant={active ? "default" : "muted"}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex min-h-11 items-center gap-3 rounded-[var(--radius-input)] py-2 text-sm transition-colors",
        active
          ? "bg-mint-soft text-mint before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-mint"
          : "hover:bg-surface-1 hover:text-text-primary",
        depth === 0 ? "px-3" : depth === 1 ? "pl-8 pr-3" : "pl-12 pr-3"
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="whitespace-nowrap">{item.label}</span>
    </Link>
  );
}

interface NavGroupProps {
  item: NavItem;
  pathname: string;
  depth: number;
}

function MobileNavGroup({ item, pathname, depth }: NavGroupProps): ReactElement {
  const subtreeActive =
    pathname === item.href ||
    pathname.startsWith(`${item.href}/`);
  const [open, setOpen] = useState<boolean>(subtreeActive);
  const Icon = item.Icon;

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "relative flex min-h-11 items-center gap-3 rounded-[var(--radius-input)] py-2 text-sm transition-colors",
          subtreeActive
            ? "bg-mint-soft text-mint before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-mint"
            : "text-text-secondary hover:bg-surface-1 hover:text-text-primary",
          depth === 0 ? "px-3" : depth === 1 ? "pl-8 pr-3" : "pl-12 pr-3"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="flex-1 whitespace-nowrap text-left">{item.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform",
            open ? "rotate-0" : "-rotate-90"
          )}
        />
      </button>
      {open && (
        <div className="flex flex-col gap-0.5">
          {item.children?.map((child) =>
            child.children?.length ? (
              <MobileNavGroup key={child.href} item={child} pathname={pathname} depth={depth + 1} />
            ) : (
              <MobileNavLink key={child.href} item={child} pathname={pathname} depth={depth + 1} />
            )
          )}
        </div>
      )}
    </div>
  );
}

export function MobileNavList({ visibleHrefs }: MobileNavListProps = {}): ReactElement {
  const pathname = usePathname() ?? "";
  const items = visibleHrefs
    ? filterVisible(ALL_NAV_ITEMS, new Set(visibleHrefs))
    : ALL_NAV_ITEMS;

  return (
    <nav aria-label="Primary" className="flex flex-1 flex-col gap-0.5 px-3">
      {items.map((item) =>
        item.children?.length ? (
          <MobileNavGroup key={item.href} item={item} pathname={pathname} depth={0} />
        ) : (
          <MobileNavLink key={item.href} item={item} pathname={pathname} depth={0} />
        )
      )}
    </nav>
  );
}
