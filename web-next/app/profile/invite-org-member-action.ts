"use server";

import { z } from "zod";
import { createServerClient } from "@/lib/supabase-server";

/**
 * Phase 30.1-04 OAR-08: invite a teammate by email.
 *
 * Three-layer admin gate (T-30.1-23):
 *   1. Zod schema (input shape: org_id uuid, valid email).
 *   2. supabase.auth.getUser() server-side identity check.
 *   3. organization_admins row lookup for (org_id, user_id).
 *
 * Then INSERTs an organization_invites row and triggers a Supabase magic-link
 * email with `redirectTo=${SITE_URL}/auth/callback?invite_id=<id>`. The
 * auth/callback route validates email match + expiry + accepted_at and
 * inserts the organization_members row on success.
 *
 * The invite row + accepted_at update form an audit chain (T-30.1-24).
 */
const schema = z.object({
  org_id: z.string().uuid(),
  email: z.string().email(),
});

export type InviteActionState = {
  ok: boolean;
  error?: string;
  fieldErrors?: { email?: string };
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "https://landraceops.com";

export async function inviteOrgMember(
  _prev: InviteActionState | undefined,
  formData: FormData,
): Promise<InviteActionState> {
  const parsed = schema.safeParse({
    org_id: formData.get("org_id"),
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
  });
  if (!parsed.success) {
    const fe = parsed.error.flatten().fieldErrors;
    return { ok: false, fieldErrors: { email: fe.email?.[0] } };
  }

  const supabase = await createServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "Sign in required" };

  // Defense-in-depth admin check. RLS would also block the insert, but a
  // dedicated round-trip lets us return a friendly error instead of a
  // generic "Could not save invite" if the role check is what failed.
  const { data: adminRow } = await supabase
    .from("organization_admins")
    .select("user_id")
    .eq("org_id", parsed.data.org_id)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!adminRow) return { ok: false, error: "You are not an admin of this org" };

  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: invite, error: insertErr } = await supabase
    .from("organization_invites")
    .insert({
      org_id: parsed.data.org_id,
      email: parsed.data.email,
      invited_by: user.id,
      expires_at: expiresAt,
    })
    .select("id")
    .single();
  if (insertErr || !invite) return { ok: false, error: "Could not save invite" };

  const redirectTo = `${SITE_URL}/auth/callback?invite_id=${invite.id}`;
  const { error: otpErr } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { emailRedirectTo: redirectTo },
  });
  if (otpErr) return { ok: false, error: "Could not send invite email" };

  return { ok: true };
}
