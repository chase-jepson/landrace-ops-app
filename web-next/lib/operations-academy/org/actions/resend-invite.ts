"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import { getSeatMath } from "@/lib/operations-academy/org/queries";
import type { ActionResult } from "../types";

const schema = z.object({
  invite_id: z.string().min(1, "Invite id is required.")
});

interface InviteRow {
  id: string;
  org_id: string;
  email: string;
  role_slug: string | null;
  store_ids: string[];
  expires_at: string;
  accepted_at: string | null;
}

export async function resendInviteAction(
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
  const { data: inviteData } = await supabase
    .from("organization_invites")
    .select("id, org_id, email, role_slug, store_ids, expires_at, accepted_at")
    .eq("id", invite_id)
    .eq("org_id", ctx.org.id)
    .maybeSingle();

  if (!inviteData) {
    return { ok: false, error: "Invite not found in your organization." };
  }

  const invite = inviteData as InviteRow;

  if (invite.accepted_at) {
    return { ok: false, error: "This invite was already accepted." };
  }

  const isExpired = new Date(invite.expires_at) <= new Date();

  if (isExpired) {
    // Seat-cap pre-flight for the new invite slot
    const seats = await getSeatMath(ctx.org.id, ctx.org.seatCap);
    if (seats.available <= 0) {
      return { ok: false, error: "No seats available. Buy more seats to re-invite." };
    }

    // Delete the expired invite row
    await supabase.from("organization_invites").delete().eq("id", invite_id);

    // Create a fresh invite row with a new 7-day expiry
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const { data: newInvite, error: insertErr } = await supabase
      .from("organization_invites")
      .insert({
        org_id: ctx.org.id,
        email: invite.email,
        invited_by: ctx.userId,
        role_slug: invite.role_slug,
        store_ids: invite.store_ids,
        expires_at: expiresAt
      })
      .select("id")
      .single();

    if (insertErr || !newInvite) {
      return { ok: false, error: "Could not create new invite. Try again." };
    }
  }

  // Send (or re-send) the Supabase invite email
  const serviceClient = createServiceRoleClient();
  const { error: emailErr } = await serviceClient.auth.admin.inviteUserByEmail(invite.email, {
    data: { org_id: ctx.org.id, role_slug: invite.role_slug }
  });

  if (emailErr) {
    return { ok: false, error: "Invite saved but email failed to send. Try again." };
  }

  return { ok: true };
}
