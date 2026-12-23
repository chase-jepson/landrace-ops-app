"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  user_id: z.string().min(1, "user_id is required.")
});

export async function demoteAdminAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const parsed = schema.safeParse({ user_id: formData.get("user_id") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { user_id } = parsed.data;

  const supabase = createServiceRoleClient();

  // Invariant: target must currently be admin of caller's org
  const { data: adminRow } = await supabase
    .from("organization_admins")
    .select("user_id")
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id)
    .maybeSingle();
  if (!adminRow) {
    return { ok: false, error: "That user is not an admin of your organization." };
  }

  // Invariant: demotion cannot leave the org with zero admins
  const { data: remainingAdmins } = await supabase
    .from("organization_admins")
    .select("user_id")
    .eq("org_id", ctx.org.id)
    .neq("user_id", user_id);
  if (!remainingAdmins || remainingAdmins.length === 0) {
    return {
      ok: false,
      error: "Cannot demote the last admin. Promote another member first."
    };
  }

  const { error: deleteErr } = await supabase
    .from("organization_admins")
    .delete()
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id);
  if (deleteErr) {
    return { ok: false, error: "Could not demote admin. Try again." };
  }

  return { ok: true };
}
