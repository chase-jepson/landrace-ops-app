"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  role_id: z.string().min(1, "role_id is required.")
});

export async function deleteRoleAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const parsed = schema.safeParse({ role_id: formData.get("role_id") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { role_id } = parsed.data;

  const supabase = createServiceRoleClient();

  // Verify role belongs to caller's org
  const { data: roleRow } = await supabase
    .from("organization_roles")
    .select("id, slug")
    .eq("org_id", ctx.org.id)
    .eq("id", role_id)
    .maybeSingle();
  if (!roleRow) {
    return { ok: false, error: "Role not found in your organization." };
  }

  const role = roleRow as { id: string; slug: string };

  // Block deletion when any member (active OR deactivated) currently holds this role.
  const { data: holders } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", ctx.org.id)
    .eq("role_slug", role.slug);

  if (holders && holders.length > 0) {
    return {
      ok: false,
      error: "Roles cannot be deleted when assigned to a user."
    };
  }

  const { error: deleteErr } = await supabase
    .from("organization_roles")
    .delete()
    .eq("org_id", ctx.org.id)
    .eq("id", role_id);
  if (deleteErr) {
    return { ok: false, error: "Could not delete role. Try again." };
  }

  return { ok: true };
}
