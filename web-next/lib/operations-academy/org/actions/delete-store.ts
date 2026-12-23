"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "../auth";
import type { ActionResult } from "../types";

const schema = z.object({
  store_id: z.string().min(1, "store_id is required.")
});

export async function deleteStoreAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const parsed = schema.safeParse({ store_id: formData.get("store_id") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { store_id } = parsed.data;

  const supabase = createServiceRoleClient();

  // Invariant: store belongs to caller's org
  const { data: storeRow } = await supabase
    .from("organization_stores")
    .select("id")
    .eq("org_id", ctx.org.id)
    .eq("id", store_id)
    .maybeSingle();
  if (!storeRow) {
    return { ok: false, error: "Store not found in your organization." };
  }

  // Invariant: no active member would be left with zero stores after deletion.
  // Step 1: find all user_ids currently assigned to this store.
  const { data: assignedRows } = await supabase
    .from("organization_member_stores")
    .select("user_id")
    .eq("store_id", store_id);

  const assignedUserIds = (assignedRows ?? []).map((r) => r.user_id);

  if (assignedUserIds.length > 0) {
    // Step 2: filter to active members only.
    const { data: activeMembers } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", ctx.org.id)
      .is("deactivated_at", null)
      .in("user_id", assignedUserIds);

    const activeMemberIds = (activeMembers ?? []).map((m) => m.user_id);

    // Step 3: for each active member, check if they have any OTHER store assignments.
    for (const userId of activeMemberIds) {
      const { data: otherStores } = await supabase
        .from("organization_member_stores")
        .select("store_id")
        .eq("org_id", ctx.org.id)
        .eq("user_id", userId)
        .neq("store_id", store_id);

      if (!otherStores || otherStores.length === 0) {
        return {
          ok: false,
          error:
            "Cannot delete this store: one or more active members are assigned only to this store. Reassign them first."
        };
      }
    }
  }

  const { error: deleteErr } = await supabase
    .from("organization_stores")
    .delete()
    .eq("org_id", ctx.org.id)
    .eq("id", store_id);
  if (deleteErr) {
    return { ok: false, error: "Could not delete store. Try again." };
  }

  return { ok: true };
}
