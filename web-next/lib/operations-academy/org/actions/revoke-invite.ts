"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import type { ActionResult } from "../types";

const schema = z.object({
  invite_id: z.string().min(1, "Invite id is required.")
});

export async function revokeInviteAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const parsed = schema.safeParse({ invite_id: formData.get("invite_id") });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0]);
      if (!fieldErrors[key]) fieldErrors[key] = issue.message;
    }
    return { ok: false, error: "Check your input.", fieldErrors };
  }

  const ctx = await requireOrgAdmin();
  const { invite_id } = parsed.data;
  const supabase = createServiceRoleClient();

  // Fetch invite and verify it belongs to caller's org
  const { data: invite } = await supabase
    .from("organization_invites")
    .select("id, org_id, accepted_at")
    .eq("id", invite_id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();

  if (!invite) {
    return { ok: false, error: "Invite not found in your organization." };
  }

  if ((invite as { accepted_at: string | null }).accepted_at) {
    return { ok: false, error: "This invite was already accepted and cannot be revoked." };
  }

  // Delete the invite (frees the seat slot)
  const { error: deleteErr } = await supabase
    .from("organization_invites")
    .delete()
    .eq("id", invite_id);

  if (deleteErr) {
    return { ok: false, error: "Could not revoke invite. Try again." };
  }

  return { ok: true };
}
