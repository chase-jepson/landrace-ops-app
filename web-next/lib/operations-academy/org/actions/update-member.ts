"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  user_id: z.string().min(1, "user_id is required."),
  role_slug: z.string().trim().min(1).max(80).optional().nullable(),
  store_ids: z
    .array(z.string().min(1, "Invalid store id."))
    .min(1, "Assign at least one store.")
});

export async function updateMemberAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const storeIds = formData.getAll("store_ids").map((v) => String(v)).filter(Boolean);
  const rawRoleSlug = formData.get("role_slug");
  const parsed = schema.safeParse({
    user_id: formData.get("user_id"),
    role_slug: rawRoleSlug ? String(rawRoleSlug) : null,
    store_ids: storeIds
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { user_id, role_slug, store_ids } = parsed.data;

  const supabase = createServiceRoleClient();

  // Verify member belongs to caller's org
  const { data: memberRow } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id)
    .maybeSingle();
  if (!memberRow) {
    return { ok: false, error: "That user is not a member of your organization." };
  }

  // Verify all store_ids belong to this org
  const { data: validStores } = await supabase
    .from("organization_stores")
    .select("id")
    .eq("org_id", ctx.org.id)
    .in("id", store_ids);
  if (!validStores || validStores.length !== store_ids.length) {
    return {
      ok: false,
      error: "Invalid store selection: one or more stores do not belong to your organization."
    };
  }

  // Verify role_slug belongs to this org if provided
  if (role_slug) {
    const { data: roleRow } = await supabase
      .from("organization_roles")
      .select("slug")
      .eq("org_id", ctx.org.id)
      .eq("slug", role_slug)
      .maybeSingle();
    if (!roleRow) {
      return { ok: false, error: "That role does not exist in your organization." };
    }
  }

  // Update role_slug on member row
  const { error: updateErr } = await supabase
    .from("organization_members")
    .update({ role_slug: role_slug ?? null })
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id);
  if (updateErr) {
    return { ok: false, error: "Could not update member role. Try again." };
  }

  // Replace member-store rows: delete then insert
  const { error: deleteErr } = await supabase
    .from("organization_member_stores")
    .delete()
    .eq("org_id", ctx.org.id)
    .eq("user_id", user_id);
  if (deleteErr) {
    return { ok: false, error: "Could not update member stores. Try again." };
  }

  const storeRows = store_ids.map((storeId) => ({
    org_id: ctx.org.id,
    user_id,
    store_id: storeId
  }));
  const { error: insertErr } = await supabase
    .from("organization_member_stores")
    .insert(storeRows);
  if (insertErr) {
    return { ok: false, error: "Could not save store assignments. Try again." };
  }

  return { ok: true };
}
