"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  user_id: z.string().min(1, "user_id is required.")
});

export async function promoteAdminAction(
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

  // Invariant: target must be a member of caller's org
  const { data: memberRow } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id)
    .maybeSingle();
  if (!memberRow) {
    return { ok: false, error: "That user is not a member of your organization." };
  }

  // Pre-check: reject cleanly if already admin (unique constraint would also enforce this)
  const { data: existingAdmin } = await supabase
    .from("organization_admins")
    .select("user_id")
    .eq("user_id", user_id)
    .maybeSingle();
  if (existingAdmin) {
    return { ok: false, error: "That user is already an admin of an organization." };
  }

  const { error: insertErr } = await supabase
    .from("organization_admins")
    .insert({ org_id: ctx.org.id, user_id });
  if (insertErr) {
    return { ok: false, error: "Could not promote user to admin. Try again." };
  }

  return { ok: true };
}
