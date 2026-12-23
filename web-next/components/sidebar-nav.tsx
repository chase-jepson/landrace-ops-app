"use client";

import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { useState, type ReactElement } from "react";
import { Link } from "@/components/ui/link";
import { cn } from "@/lib/cn";
import { ALL_NAV_ITEMS, type NavItem } from "@/components/sidebar-nav-data";

export type { NavItem } from "@/components/sidebar-nav-data";
export {
  ALL_NAV_ITEMS,
  EXTRA_LABELS,
  labelForPath,
} from "@/components/sidebar-nav-data";

interface SidebarNavProps {
  visibleHrefs?: string[];
}

/** Filter a nav subtree to only items whose href is in `visibleHrefs`.
 *  Children are filtered recursively. A parent stays visible if its own href
 *  is allowed even when no children pass — prevents accidentally hiding the
 *  parent link. */
function filterVisible(items: NavItem[], visibleHrefs: Set<string>): NavItem[] {
  const out: NavItem[] = [];
  for (const it of items) {
    if (!visibleHrefs.has(it.href)) continue;
    const filteredChildren = it.children ? filterVisible(it.children, visibleHrefs) : undefined;
    out.push({ ...it, children: filteredChildren?.length ? filteredChildren : undefined });
  }
  return out;
}

/** Phase 33.x option-A active-state matcher. An item is active when the
 *  current pathname is exactly its href OR is nested under it (prefix match
 *  with a trailing slash so /admin doesn't match /admin-foo). The /admin
 *  parent stays highlighted while a child is active so admins always see
 *  where in the hierarchy they are.
 *
 *  When `exact` is true the item is active only on exact pathname match.
 *  Used by the Admin → Overview child (href=/admin) so it doesn't shadow
 *  every other /admin/** sub-route. */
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

function NavLink({ item, pathname, depth }: NavLinkProps): ReactElement {
  const active = isActive(item, pathname);
  const Icon = item.Icon;
  return (
    <Link
      href={item.href}
      variant={active ? "default" : "muted"}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group/nav relative flex items-center gap-3 rounded-[var(--radius-input)] py-2 text-sm transition-colors",
        // Left-edge accent bar on active. Children sit deeper so the bar
        // still reads as "this section is active" without colliding with
        // the parent's bar.
        active
          ? "bg-mint-soft text-mint before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-mint"
          : "text-text-secondary hover:bg-surface-1 hover:text-text-primary",
        depth === 0 ? "px-3" : depth === 1 ? "pl-8 pr-3" : "pl-12 pr-3"
      )}
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
      <span className="sidebar-label whitespace-nowrap">{item.label}</span>
    </Link>
  );
}

interface NavGroupProps {
  item: NavItem;
  pathname: string;
  depth: number;
}

/** A nav item with `children`. Renders an expandable parent button on top
 *  and the children indented underneath. Auto-expands when the current
 *  pathname is anywhere in the subtree so the active item is always
 *  visible without an extra click. */
function NavGroup({ item, pathname, depth }: NavGroupProps): ReactElement {
  // Phase 33.x option-A: a parent is "subtreeActive" whenever the current
  // pathname is at or beneath its href, regardless of which leaf is active.
  // The parent then takes the same active treatment (bg-mint-soft + accent
  // bar) so the user always sees which top-level section they're in. The
  // active leaf inside the subtree gets its own accent bar at a deeper
  // indent, so the two bars visually nest rather than collide.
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
          "group/nav relative flex items-center gap-3 rounded-[var(--radius-input)] py-2 text-sm transition-colors",
          subtreeActive
            ? "bg-mint-soft text-mint before:absolute before:left-0 before:top-1/2 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-r-full before:bg-mint"
            : "text-text-secondary hover:bg-surface-1 hover:text-text-primary",
          depth === 0 ? "px-3" : depth === 1 ? "pl-8 pr-3" : "pl-12 pr-3"
        )}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="sidebar-label flex-1 whitespace-nowrap text-left">{item.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "sidebar-label h-3.5 w-3.5 shrink-0 transition-transform",
            open ? "rotate-0" : "-rotate-90"
          )}
        />
      </button>
      {open && (
        // sidebar-children is visually hidden when the sidebar is collapsed
        // (via globals.css media query on group/sidebar). On hover-expand the
        // CSS reveals the section. Prevents the strip-of-bare-icons look
        // Seen on /admin when the rail is collapsed.
        <div className="sidebar-children flex flex-col gap-0.5">
          {item.children?.map((child) =>
            child.children?.length ? (
              <NavGroup key={child.href} item={child} pathname={pathname} depth={depth + 1} />
            ) : (
              <NavLink key={child.href} item={child} pathname={pathname} depth={depth + 1} />
            )
          )}
        </div>
      )}
    </div>
  );
}

export function SidebarNav({ visibleHrefs }: SidebarNavProps = {}): ReactElement {
  const pathname = usePathname() ?? "";
  const items = visibleHrefs
    ? filterVisible(ALL_NAV_ITEMS, new Set(visibleHrefs))
    : ALL_NAV_ITEMS;

  return (
    <nav aria-label="Primary" className="flex flex-1 flex-col gap-0.5 px-3">
      {items.map((item) =>
        item.children?.length ? (
          <NavGroup key={item.href} item={item} pathname={pathname} depth={0} />
        ) : (
          <NavLink key={item.href} item={item} pathname={pathname} depth={0} />
        )
      )}
    </nav>
  );
}
