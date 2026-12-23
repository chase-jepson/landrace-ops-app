"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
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

export async function acceptInviteAction(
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

  const userClient = await createServerClient();
  const {
    data: { user }
  } = await userClient.auth.getUser();
  if (!user) {
    return { ok: false, error: "Please sign in to accept this invite." };
  }

  const supabase = createServiceRoleClient();
  const { invite_id } = parsed.data;

  // Fetch the invite
  const { data: inviteData } = await supabase
    .from("organization_invites")
    .select("id, org_id, email, role_slug, store_ids, expires_at, accepted_at")
    .eq("id", invite_id)
    .maybeSingle();

  if (!inviteData) {
    return { ok: false, error: "Invite not found or has been revoked." };
  }

  const invite = inviteData as InviteRow;

  // Idempotency: if already accepted, just redirect
  if (invite.accepted_at) {
    redirect("/operations-academy");
  }

  // Check expiry
  if (new Date(invite.expires_at) <= new Date()) {
    return { ok: false, error: "This invite has expired. Ask your admin to resend it." };
  }

  // Verify session email matches invite email (Supabase enforces this at the
  // magic-link level, but we double-check here per the spec threat model)
  if (invite.email.toLowerCase() !== (user.email ?? "").toLowerCase()) {
    return { ok: false, error: "This invite was sent to a different email address." };
  }

  // Idempotency: check if member row already exists
  const { data: existingMember } = await supabase
    .from("organization_members")
    .select("user_id")
    .eq("org_id", invite.org_id)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!existingMember) {
    // Insert member row
    const { error: memberErr } = await supabase
      .from("organization_members")
      .insert({
        org_id: invite.org_id,
        user_id: user.id,
        role: "member",
        role_slug: invite.role_slug,
        accepted_invite_at: new Date().toISOString()
      });

    if (memberErr) {
      return { ok: false, error: "Could not create your membership. Contact your admin." };
    }

    // Insert member-store rows
    if (invite.store_ids.length > 0) {
      const storeRows = invite.store_ids.map((store_id) => ({
        org_id: invite.org_id,
        user_id: user.id,
        store_id
      }));
      const { error: storesErr } = await supabase
        .from("organization_member_stores")
        .insert(storeRows);

      if (storesErr) {
        // Best-effort cleanup of the member row
        await supabase
          .from("organization_members")
          .delete()
          // Using eq chain which returns a builder; result ignored intentionally
          .eq("org_id", invite.org_id)
          .eq("user_id", user.id);
        return { ok: false, error: "Could not assign stores to your membership. Contact your admin." };
      }
    }
  }

  // Stamp accepted_at on the invite
  await supabase
    .from("organization_invites")
    .update({ accepted_at: new Date().toISOString() })
    .eq("id", invite_id);

  redirect("/operations-academy");
}
