import type { ReactElement } from "react";
import { isFeatureEnabled } from "@/lib/feature-flags";
import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { SidebarNav } from "./sidebar-nav";
import { ALL_NAV_ITEMS, type NavItem } from "./sidebar-nav-data";

/** Flatten a nav tree to the set of hrefs it contains. Used so visibility
 *  checks (admin gate, feature flags) can return one flat allow-list that
 *  the client SidebarNav uses to decide what to render at any depth. */
function flattenHrefs(items: NavItem[]): string[] {
  const out: string[] = [];
  for (const it of items) {
    out.push(it.href);
    if (it.children?.length) out.push(...flattenHrefs(it.children));
  }
  return out;
}

/** Org-admin manage hrefs — included in visibleHrefs only when the current
 *  user has a row in organization_admins. The /manage layout calls
 *  requireOrgAdmin() independently for defense-in-depth. */
const MANAGE_HREFS = [
  "/operations-academy/manage/team-members",
  "/operations-academy/manage/required-training",
  "/operations-academy/manage/team-progress",
  "/operations-academy/manage/org-settings",
];

/**
 * Phase 30.1-04 OAR-11 + 33-14 Task 4: compute the set of nav hrefs the
 * current viewer should see, based on admin status + feature flags. Exported
 * so both the desktop sidebar wrapper and the mobile drawer can call it once
 * per request and pass the resulting array down to client components as a
 * prop.
 *
 * Rules:
 *   - Admins (user_profiles.role === "admin") see every nav item including
 *     /admin.
 *   - Non-admins NEVER see /admin (defense-in-depth alongside the requireAdmin
 *     gate in (admin)/admin/layout.tsx — the layout 404s direct hits, this
 *     helper just hides the link).
 *   - Non-admins see /operations-academy always; /market-scan +
 *     /curated-catalog only when their respective feature flag is true.
 *   - Org admins (organization_admins row present) additionally see the
 *     /operations-academy/manage/* sub-navigation.
 *
 * Anonymous viewers are treated as non-admins.
 */
export async function getVisibleNavHrefs(): Promise<string[]> {
  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();

  let isAdmin = false;
  let isOrgAdmin = false;
  if (user) {
    // The organization_admins SELECT RLS policy requires a co-existing
    // organization_members row, which a fresh org admin does not have. Use
    // service-role for that lookup; the user has already been authenticated
    // by auth.getUser() above so the read is safe and scoped to their id.
    const serviceClient = createServiceRoleClient();
    const [profileResult, orgAdminResult] = await Promise.all([
      supabase
        .from("user_profiles")
        .select("role")
        .eq("user_id", user.id)
        .maybeSingle(),
      serviceClient
        .from("organization_admins")
        .select("org_id")
        .eq("user_id", user.id)
        .maybeSingle(),
    ]);
    isAdmin = profileResult.data?.role === "admin";
    isOrgAdmin = orgAdminResult.data != null;
  }

  if (isAdmin) {
    // Admins get the full tree including every nested child href under /admin.
    // They also see Manage team since they may run an org.
    const hrefs = flattenHrefs(ALL_NAV_ITEMS);
    return isOrgAdmin ? hrefs : hrefs.filter((h) => !MANAGE_HREFS.includes(h));
  }

  const [marketScanOn, catalogOn, triviaOn] = await Promise.all([
    isFeatureEnabled("market_scan_enabled"),
    isFeatureEnabled("curated_catalog_enabled"),
    isFeatureEnabled("trivia_enabled"),
  ]);

  // Non-admins see only the top-level public items, gated by feature flags.
  // Admin children are excluded entirely because /admin is excluded.
  const hrefs = ALL_NAV_ITEMS.filter((i) => {
    if (i.href === "/admin") return false;
    if (i.href === "/market-scan") return marketScanOn;
    if (i.href === "/curated-catalog") return catalogOn;
    if (i.href === "/trivia") return triviaOn;
    return true;
  }).map((i) => i.href);

  // Include the Operations Academy parent href plus the manage sub-hrefs only
  // for org admins. The parent is always included (see above); we conditionally
  // add the child hrefs so SidebarNav renders "Manage team" for org admins.
  if (isOrgAdmin) {
    hrefs.push(...MANAGE_HREFS);
  }

  return hrefs;
}

/** Server component wrapper around <SidebarNav> for callers that just want
 *  "drop in the sidebar with the right items." AppShell calls
 *  getVisibleNavHrefs() directly so it can share the result with the mobile
 *  drawer too. */
export async function SidebarNavServer(): Promise<ReactElement> {
  const visibleHrefs = await getVisibleNavHrefs();
  return <SidebarNav visibleHrefs={visibleHrefs} />;
}
