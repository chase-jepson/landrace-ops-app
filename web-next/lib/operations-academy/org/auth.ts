// web-next/lib/operations-academy/org/auth.ts
import { notFound } from "next/navigation";
import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";

export interface OrgAdminContext {
  userId: string;
  org: {
    id: string;
    name: string;
    seatCap: number;
    overdueDays: number;
  };
}

/**
 * Server-only. Resolves the (single) org the caller admins, or throws
 * notFound() for non-admins. Mirrors lib/admin/auth.ts pattern.
 *
 * Per spec: a user can be admin of at most one org. The unique constraint
 * on organization_admins.user_id makes the .maybeSingle() call safe.
 *
 * Uses the user-bound client only for authentication (auth.getUser reads
 * the session cookie). The admin-row lookup runs on the service-role
 * client because the existing RLS SELECT policy on organization_admins
 * requires a corresponding organization_members row, which an admin who
 * just provisioned an org does not yet have. Authorization is derived
 * entirely from the (verified) auth.getUser() user.id.
 */
export async function requireOrgAdmin(): Promise<OrgAdminContext> {
  const userClient = await createServerClient();
  const {
    data: { user }
  } = await userClient.auth.getUser();
  if (!user) notFound();

  const supabase = createServiceRoleClient();

  const { data: adminRow } = await supabase
    .from("organization_admins")
    .select("org_id")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!adminRow) notFound();

  const { data: org } = await supabase
    .from("organizations")
    .select("id, name, seat_cap, overdue_days")
    .eq("id", (adminRow as { org_id: string }).org_id)
    .maybeSingle();
  if (!org) notFound();

  const o = org as { id: string; name: string; seat_cap: number; overdue_days: number };
  return {
    userId: user.id,
    org: { id: o.id, name: o.name, seatCap: o.seat_cap, overdueDays: o.overdue_days }
  };
}
