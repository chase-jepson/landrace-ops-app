"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  user_id: z.string().min(1, "user_id is required.")
});

export async function deactivateMemberAction(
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

  // Admins cannot deactivate themselves
  if (user_id === ctx.userId) {
    return { ok: false, error: "You cannot deactivate yourself." };
  }

  const supabase = createServiceRoleClient();

  // Verify member belongs to caller's org
  const { data: memberRow } = await supabase
    .from("organization_members")
    .select("user_id, deactivated_at, role")
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id)
    .maybeSingle();
  if (!memberRow) {
    return { ok: false, error: "That user is not a member of your organization." };
  }

  const member = memberRow as { user_id: string; deactivated_at: string | null; role: string };

  // Idempotency guard
  if (member.deactivated_at) {
    return { ok: false, error: "That member is already deactivated." };
  }

  // Block deactivating the sole admin
  if (member.role === "admin") {
    const { data: admins } = await supabase
      .from("organization_admins")
      .select("user_id")
      .eq("org_id", ctx.org.id);
    if (admins && admins.length <= 1) {
      return {
        ok: false,
        error: "Cannot deactivate the only admin. Promote another member first."
      };
    }
  }

  const { error: updateErr } = await supabase
    .from("organization_members")
    .update({ deactivated_at: new Date().toISOString() })
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id);
  if (updateErr) {
    return { ok: false, error: "Could not deactivate member. Try again." };
  }

  return { ok: true };
}
