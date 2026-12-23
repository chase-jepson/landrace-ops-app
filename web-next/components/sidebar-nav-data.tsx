import {
  Activity,
  Bell,
  BookOpen,
  DollarSign,
  FileText,
  Heart,
  LayoutDashboard,
  MapPin,
  Package,
  ScrollText,
  Settings,
  ShieldCheck,
  ToggleLeft,
  Trophy,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  href: string;
  label: string;
  Icon: LucideIcon;
  /** Phase 33.x: Optional nested entries. When present and the viewer has
   *  visibility for the parent href, the children render as an indented
   *  sub-list (collapsible). Used today for the Admin section so admins get
   *  the full /admin/** taxonomy under one parent without a separate shell. */
  children?: NavItem[];
  /** When true, this item is "active" only when pathname === href, never on
   *  prefix match. Used for the Admin → Overview child whose href is /admin
   *  (same as the parent) — without this it would highlight on every
   *  /admin/** route. */
  exact?: boolean;
}

/** Per-tool color dot used in place of an icon for Admin → Tools children.
 *  Mirrors the original AdminSidebar treatment so each tool's surface color
 *  stays visible in the nested list. */
function dotIcon(varName: string): LucideIcon {
  // We type the returned component as LucideIcon for compatibility with the
  // SidebarNav consumer; the actual rendered DOM is a tiny styled span.
  const ColorDot = ((props: { size?: number | string; className?: string }) => {
    const px = typeof props.size === "number" ? `${props.size}px` : props.size ?? "8px";
    return (
      <span
        aria-hidden="true"
        className={props.className}
        style={{
          display: "inline-block",
          width: px,
          height: px,
          borderRadius: "9999px",
          backgroundColor: `var(${varName})`,
          flexShrink: 0,
        }}
      />
    );
  }) as unknown as LucideIcon;
  return ColorDot;
}

/** Phase 30.1-04 OAR-11: locked sidebar order. Operations Academy is the
 *  primary surface for the launch; Market Scan + Curated Catalog sit behind
 *  feature flags during the academy-only window. <SidebarNavServer /> reads
 *  flags + admin status and passes a filtered `visibleHrefs` prop.
 *
 *  Phase 33-14 Task 4: Admin entry appended. <SidebarNavServer /> filters
 *  /admin out for non-admin viewers; only user_profiles.role='admin' sees
 *  the link. Defense-in-depth — middleware.ts + requireAdmin() in the
 *  (admin) layout still 404 non-admins who route directly to /admin.
 *
 *  Phase 33.x option-A: Admin section is now nested as children under the
 *  Admin parent, so the global sidebar carries all admin navigation. The
 *  separate AdminSidebar was retired in favor of one unified rail.
 */
export const ALL_NAV_ITEMS: NavItem[] = [
  {
    href: "/operations-academy",
    label: "Operations Academy",
    Icon: BookOpen,
    children: [
      // Courses is the parent's own href so users can still reach the catalog
      // page when the parent is rendered as an expand-toggle button. Same
      // pattern as Admin → Overview.
      { href: "/operations-academy", label: "Courses", Icon: BookOpen, exact: true },
      { href: "/operations-academy/manage/team-members", label: "Team Members", Icon: UsersRound },
      { href: "/operations-academy/manage/required-training", label: "Required Training", Icon: ScrollText },
      { href: "/operations-academy/manage/team-progress", label: "Team Progress", Icon: FileText },
      { href: "/operations-academy/manage/org-settings", label: "Org Settings", Icon: Settings },
    ],
  },
  {
    href: "/market-scan",
    label: "Market Scan",
    Icon: MapPin,
    children: [
      // Directory is the parent's own href so users can still reach the
      // public dispensary directory when the parent renders as an
      // expand-toggle. Same pattern as Operations Academy → Courses.
      { href: "/market-scan", label: "Directory", Icon: MapPin, exact: true },
      { href: "/market-scan/my-reports", label: "My Reports", Icon: FileText },
    ],
  },
  { href: "/curated-catalog", label: "Curated Catalog", Icon: Package },
  { href: "/trivia", label: "Landrace Trivia", Icon: Trophy },
  {
    href: "/admin",
    label: "Admin",
    Icon: ShieldCheck,
    children: [
      { href: "/admin", label: "Overview", Icon: LayoutDashboard, exact: true },
      {
        href: "/admin/tools",
        label: "Tools",
        Icon: Wrench,
        children: [
          { href: "/admin/tools/compare", label: "Compare", Icon: dotIcon("--color-surface-compare") },
          { href: "/admin/tools/training", label: "Training", Icon: dotIcon("--color-surface-training") },
          { href: "/admin/tools/website", label: "Website", Icon: dotIcon("--color-surface-website") },
        ],
      },
      { href: "/admin/users", label: "Users", Icon: Users },
      { href: "/admin/reports", label: "Reports", Icon: FileText },
      { href: "/admin/revenue", label: "Revenue", Icon: DollarSign },
      { href: "/admin/system", label: "System", Icon: Activity },
      { href: "/admin/platform", label: "Platform", Icon: Heart },
      { href: "/admin/audit", label: "Audit Log", Icon: ScrollText },
      { href: "/admin/feature-flags", label: "Flags", Icon: ToggleLeft },
      { href: "/admin/alerts", label: "Alerts", Icon: Bell },
    ],
  },
];

/** Topbar labels for routes that are NOT in ALL_NAV_ITEMS. Add new entries
 *  here to give /profile etc. a title in the AppShell topbar via
 *  labelForPath() below.
 *
 *  /admin/** routes intentionally are NOT listed here. They all resolve to
 *  "Admin" (the parent label) via prefix-match in labelForPath(); the
 *  Breadcrumbs component then renders the sub-segments to the right of the
 *  title. This keeps the topbar reading "Admin > Users" instead of the
 *  redundant "Users > Users" we'd get if /admin/users had its own override. */
export const EXTRA_LABELS: Record<string, string> = {
  "/profile": "Profile",
};

/** Returns the label that matches the current pathname, or null if no nav
 *  item matches. Server-safe so AppShell, page-title, and tests can all
 *  share one source of truth without crossing the client boundary. */
export function labelForPath(pathname: string): string | null {
  if (EXTRA_LABELS[pathname]) return EXTRA_LABELS[pathname];
  for (const item of ALL_NAV_ITEMS) {
    if (pathname === item.href || pathname.startsWith(`${item.href}/`)) {
      return item.label;
    }
  }
  if (pathname.startsWith("/cert/")) return "Certificate";
  return null;
}
