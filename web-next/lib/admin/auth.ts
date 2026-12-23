// Phase 33-06 — server-only admin auth guard.
//
// `requireAdmin()` is the single entry point every /admin RSC and every
// withAdminAudit-wrapped /api/admin/* handler calls before doing real work.
// On any failure (no session OR not an admin) we throw `notFound()` so the
// caller renders 404, never 403 — admins are not advertised to non-admins
// per ROADMAP SC #1.
//
// The role comes from the database on every call.
//
// `import "server-only"` is REQUIRED. The CI guard
// `scripts/assert_admin_isolation.ts` (Plan 33-04) walks every "use client"
// module's transitive imports and fails the build if anything in
// `web-next/lib/admin/**` is reachable from a public client chunk (SC #14).
import "server-only";

import { notFound } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";

export type AdminUser = {
  id: string;
  email: string;
  user_role: "admin";
};

export async function requireAdmin(): Promise<AdminUser> {
  const supabase = await createServerClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) notFound();

  // Source of truth: user_profiles.role. RLS on user_profiles permits
  // each user to read their own row, so this lookup succeeds for the
  // signed-in user without service_role. Phase 35 F-1 migration ensures
  // the role column is read-only at the RLS layer (no self-promotion).
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role")
    .eq("user_id", user.id)
    .maybeSingle();
  const role = (profile as { role?: string } | null | undefined)?.role ?? null;

  if (role !== "admin") notFound();

  return {
    id: user.id,
    email: user.email ?? "",
    user_role: "admin"
  };
}
