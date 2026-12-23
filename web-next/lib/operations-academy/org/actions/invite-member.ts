"use server";

import { z } from "zod";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";
import { getSeatMath } from "@/lib/operations-academy/org/queries";
import { sendBrandedEmail } from "@/lib/email/resend";
import { buildMemberAddedEmail } from "@/lib/email/templates/member-added";
import { emitEventServer, trackErrorServer } from "@/lib/telemetry-server";
import type { ActionResult } from "../types";

const schema = z.object({
  email: z.string().trim().email("Enter a valid email address."),
  role_slug: z.string().trim().min(1).max(80).optional(),
  store_ids: z
    .array(z.string().min(1, "Invalid store id."))
    .min(1, "Assign at least one store.")
});

export async function inviteMemberAction(
  _prev: ActionResult | undefined,
  formData: FormData
): Promise<ActionResult> {
  const storeIds = formData.getAll("store_ids").map((v) => String(v)).filter(Boolean);
  const rawRoleSlug = formData.get("role_slug");
  const parsed = schema.safeParse({
    email: formData.get("email"),
    role_slug: rawRoleSlug ? String(rawRoleSlug) : undefined,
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
  const { email, role_slug, store_ids } = parsed.data;

  // Seat-cap pre-flight
  const seats = await getSeatMath(ctx.org.id, ctx.org.seatCap);
  if (seats.available <= 0) {
    return { ok: false, error: "No seats available. Buy more seats to invite members." };
  }

  const supabase = createServiceRoleClient();

  // Verify all store_ids belong to this org
  const { data: validStores } = await supabase
    .from("organization_stores")
    .select("id")
    .eq("org_id", ctx.org.id)
    .in("id", store_ids);
  if (!validStores || validStores.length !== store_ids.length) {
    return { ok: false, error: "Invalid store selection: one or more stores do not belong to your organization." };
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

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://landraceops.com";

  // Path detection: does this email already correspond to a registered user?
  // If yes, we skip the Supabase invite-token flow entirely and grant
  // membership directly. The user signs in with their existing credentials
  // and lands on /operations-academy with the org already attached.
  const { data: existingUserId } = await supabase.rpc("get_user_id_by_email", {
    p_email: email
  });

  if (existingUserId) {
    // Path 1 — direct grant. Idempotency: if they're already a member of
    // this org, surface that as an error (no silent re-invite of someone
    // who's already in).
    const { data: existingMember } = await supabase
      .from("organization_members")
      .select("user_id")
      .eq("org_id", ctx.org.id)
      .eq("user_id", existingUserId)
      .maybeSingle();
    if (existingMember) {
      return { ok: false, error: `${email} is already a member.` };
    }

    const { error: memberErr } = await supabase
      .from("organization_members")
      .insert({
        org_id: ctx.org.id,
        user_id: existingUserId,
        role: "member",
        role_slug: role_slug ?? null,
        accepted_invite_at: new Date().toISOString()
      });
    if (memberErr) {
      return { ok: false, error: "Could not add member. Try again." };
    }

    if (store_ids.length > 0) {
      const storeRows = store_ids.map((store_id) => ({
        org_id: ctx.org.id,
        user_id: existingUserId,
        store_id
      }));
      const { error: storesErr } = await supabase
        .from("organization_member_stores")
        .insert(storeRows);
      if (storesErr) {
        // Best-effort cleanup so we don't leave a memberless-stores
        // half-state on retry.
        await supabase
          .from("organization_members")
          .delete()
          .eq("org_id", ctx.org.id)
          .eq("user_id", existingUserId);
        return { ok: false, error: "Could not assign stores. Try again." };
      }
    }

    // Notification email (non-fatal — membership grant is the source of
    // truth, the email is courtesy). surface the failure to
    // logs + telemetry + caller-visible warning so the org admin knows the
    // user wasn't notified, instead of the previous silent drop.
    const { subject, html } = buildMemberAddedEmail({ orgName: ctx.org.name, siteUrl });
    const sendResult = await sendBrandedEmail({ to: email, subject, html });
    if (!sendResult.ok) {
      console.error("[invite-member] notification email failed:", {
        org_id: ctx.org.id,
        error: sendResult.error
      });
      await trackErrorServer({
        level: "error",
        surface: "web-next",
        message: "branded_email_send_failed",
        user_id: ctx.userId,
        properties: {
          org_id: ctx.org.id,
          template: "member_added",
          error: sendResult.error
        }
      });
      await emitEventServer({
        event_type: "branded_email_send_failed",
        user_id: ctx.userId,
        properties: {
          org_id: ctx.org.id,
          template: "member_added",
          error_message: sendResult.error ?? "unknown"
        }
      });
      return {
        ok: true,
        warning:
          "Member added, but the notification email could not be sent. Let them know directly so they can sign in."
      };
    }

    return { ok: true };
  }

  // Path 2 — no existing account. Use the Supabase invite-token flow.
  const { data: acceptedInvite } = await supabase
    .from("organization_invites")
    .select("id, accepted_at")
    .eq("org_id", ctx.org.id)
    .eq("email", email)
    .maybeSingle();

  if (acceptedInvite?.accepted_at) {
    return { ok: false, error: `${email} is already a member.` };
  }

  // Check for existing pending (non-expired, non-accepted) invite
  const now = new Date().toISOString();
  const { data: pendingInvite } = await supabase
    .from("organization_invites")
    .select("id")
    .eq("org_id", ctx.org.id)
    .eq("email", email)
    .is("accepted_at", null)
    .gt("expires_at", now)
    .maybeSingle();

  if (pendingInvite) {
    return { ok: false, error: "An invite to this email is already pending. Use Resend if needed." };
  }

  // Insert invite row
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: inviteRow, error: inviteErr } = await supabase
    .from("organization_invites")
    .insert({
      org_id: ctx.org.id,
      email,
      invited_by: ctx.userId,
      role_slug: role_slug ?? null,
      store_ids,
      expires_at: expiresAt
    })
    .select("id")
    .single();

  if (inviteErr || !inviteRow) {
    return { ok: false, error: "Could not create invite. Try again." };
  }

  const inviteId = (inviteRow as { id: string }).id;

  // Send Supabase invite email via service-role client. The data object is
  // exposed as `{{ .Data.<key> }}` inside Supabase email templates -- see
  // Authentication > Email Templates > Invite User.
  //
  // redirectTo: where Supabase sends the user *after* it verifies the invite
  // token. NEXT_PUBLIC_SITE_URL lets dev = http://localhost:3100, prod =
  // https://landraceops.com. Whatever URL we send must also be in the
  // Authentication > URL Configuration > Redirect URLs allow-list.
  // Land directly on the accept-invite page. Supabase appends the access
  // token to the URL fragment (#access_token=...), which our client
  // component reads via the Supabase JS client.
  const redirectTo = `${siteUrl}/auth/accept-invite?invite_id=${encodeURIComponent(inviteId)}`;

  const { error: emailErr } = await supabase.auth.admin.inviteUserByEmail(email, {
    data: {
      org_id: ctx.org.id,
      org_name: ctx.org.name,
      role_slug: role_slug ?? null
    },
    redirectTo
  });
  if (emailErr) {
    // Invite row is in DB; email send failed.
    return { ok: false, error: "Invite saved but email failed to send. Try resending." };
  }

  return { ok: true };
}
