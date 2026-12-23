// Phase 33.x option-A — global topbar admin slots.
//
// Two independent slots so AppShell can place them on opposite sides of
// the topbar:
//   - <AdminBreadcrumbsSlot /> — sits next to PageTitle on the LEFT.
//     Renders the admin breadcrumb trail when the viewer is on /admin/**.
//     The Breadcrumbs component itself self-gates by pathname so it
//     renders nothing on non-admin routes.
//   - <AdminAlertsSlot /> — sits to the LEFT of UserMenu on the RIGHT.
//     Renders the AlertsPill on every page so admins always see firing
//     alerts at a glance.
//
// Both slots share one server-side admin gate (server-shared via the same
// supabase request lifecycle) — non-admins see neither slot.

import type { ReactElement } from "react";
import { createServerClient } from "@/lib/supabase-server";
import { AlertsPill } from "@/components/admin/AlertsPill";
import { Breadcrumbs } from "@/components/admin/Breadcrumbs";

async function isAdminViewer(): Promise<boolean> {
  try {
    const supabase = await createServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return false;
    const { data: profile } = await supabase
      .from("user_profiles")
      .select("role")
      .eq("user_id", user.id)
      .maybeSingle();
    return profile?.role === "admin";
  } catch {
    return false;
  }
}

export async function AdminBreadcrumbsSlot(): Promise<ReactElement | null> {
  if (!(await isAdminViewer())) return null;
  // Breadcrumbs self-gates on pathname[0] !== 'admin' so non-admin pages
  // get null. Hidden on small screens to preserve title space.
  return (
    <div className="hidden md:block">
      <Breadcrumbs />
    </div>
  );
}

export async function AdminAlertsSlot(): Promise<ReactElement | null> {
  if (!(await isAdminViewer())) return null;
  return <AlertsPill />;
}
