import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { sendBrandedEmail } from "@/lib/email/resend";
import { buildDomainAutoJoinEmail } from "@/lib/email/templates/domain-auto-join";
import { emitEventServer, trackErrorServer } from "@/lib/telemetry-server";
import { safeNext, withNext } from "@/lib/auth/safe-next";

/**
 * Supabase OAuth / email-code exchange handler.
 *
 * Phase 29 shipped the baseline exchange-code-for-session flow; Phase 30 Plan 30-04
 * extends it to route first-time users into onboarding.
 *
 * Post-exchange routing rules:
 *   1. No authenticated user (edge race) -> redirect to the next param or /profile.
 *   2. Authenticated user with no profile row OR role missing and in-industry
 *      -> redirect to the onboarding page.
 *   3. Otherwise -> redirect to `next` if it starts with "/", else /profile.
 *      (The leading-slash check is the open-redirect guard -- T-30-04-01.)
 *
 * Always asserts identity server-side with the authoritative auth lookup;
 * reading the raw session is explicitly forbidden by the Phase 30 threat
 * model (T-30-04-04).
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  const { searchParams, origin } = new URL(req.url);
  const code = searchParams.get("code");
  // #345: shared open-redirect guard (was an inline leading-slash check).
  // `nextSafe` is the validated return-to (null when absent/unsafe); `next` is
  // the concrete landing with the /profile default applied.
  const nextSafe = safeNext(searchParams.get("next"));
  const next = nextSafe ?? "/profile";

  if (!code) {
    return NextResponse.redirect(`${origin}/signin?error=missing_code`);
  }

  const supabase = await createServerClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    return NextResponse.redirect(`${origin}/signin?error=exchange_failed`);
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.redirect(`${origin}${next}`);
  }

  // 33-10b: emit verify_email at the moment a magic-link / OAuth code
  // exchange succeeds. This is the single canonical "user proved email"
  // signal — both signup-confirm and OAuth callbacks land here.
  await emitEventServer({
    event_type: "verify_email",
    user_id: user.id,
  });

  // Phase 30.1-04 OAR-07: domain-gate auto-join. If the verified user's
  // email domain matches a verified row in organization_domains, insert a
  // member row. The PK on organization_members(org_id, user_id) makes
  // duplicate inserts no-ops; we ignore errors silently because they all
  // collapse to "already a member" on this happy path.
  //
  // Auto-join only when EXACTLY one verified org matches the email domain. The user can complete sign-in normally and
  // request membership through the UI instead.
  const email = user.email ?? "";
  const emailDomain = email.split("@")[1]?.toLowerCase() ?? "";
  if (emailDomain) {
    const { data: matchingDomains } = await supabase
      .from("organization_domains")
      .select("org_id")
      .eq("domain", emailDomain)
      .not("verified_at", "is", null);
    if (matchingDomains && matchingDomains.length === 1) {
      const orgId = matchingDomains[0].org_id;
      const { error: joinErr } = await supabase
        .from("organization_members")
        .insert({ org_id: orgId, user_id: user.id, role: "member" });
      if (joinErr) {
        // RLS denial / FK / constraint failure. Do NOT block — the user is
        // already signed in. Surface the failure so the operator can debug
        // why the auto-join didn't land.
        console.error("[auth.callback] org_members domain auto-join failed:", joinErr.message);
        await trackErrorServer({
          level: "error",
          surface: "web-next",
          message: "org_auto_join_failed",
          route: "/auth/callback",
          user_id: user.id,
          properties: { org_id: orgId, code: joinErr.code, kind: "domain" }
        });
        await emitEventServer({
          event_type: "org_auto_join_failed",
          user_id: user.id,
          properties: {
            org_id: orgId,
            kind: "domain",
            error_message: joinErr.message
          }
        });
      } else if (email) {
        // Phase 36 P5.1 (web-next/01 M-10): notify the user that the
        // silent domain-based auto-join happened. Fire-and-forget — the
        // join succeeded, the email is courtesy. trackErrorServer
        // surfaces send failures (Phase 3.4 H-7) so operators can see
        // when notifications are dropping.
        const { data: org } = await supabase
          .from("organizations")
          .select("name")
          .eq("id", orgId)
          .maybeSingle();
        const orgName = (org as { name?: string } | null)?.name ?? "your organization";
        const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://landraceops.com";
        const { subject, html } = buildDomainAutoJoinEmail({
          orgName,
          emailDomain,
          siteUrl
        });
        const sendResult = await sendBrandedEmail({ to: email, subject, html });
        if (!sendResult.ok) {
          console.error("[auth.callback] domain auto-join email failed:", sendResult.error);
          await trackErrorServer({
            level: "error",
            surface: "web-next",
            message: "branded_email_send_failed",
            route: "/auth/callback",
            user_id: user.id,
            properties: {
              org_id: orgId,
              template: "domain_auto_join",
              error: sendResult.error
            }
          });
          await emitEventServer({
            event_type: "branded_email_send_failed",
            user_id: user.id,
            properties: {
              org_id: orgId,
              template: "domain_auto_join",
              error_message: sendResult.error ?? "unknown"
            }
          });
        }
      }
    }
  }

  // Phase 30.1-04 OAR-08: magic-link invite acceptance. Three checks must
  // all pass (T-30.1-21): invite exists and is unaccepted, not expired, and
  // its email matches the verified user's email exactly (case-insensitive).
  // Failure short-circuits silently; the user still completes sign-in.
  const inviteId = searchParams.get("invite_id");
  if (inviteId) {
    const { data: invite } = await supabase
      .from("organization_invites")
      .select("id, org_id, email, expires_at, accepted_at")
      .eq("id", inviteId)
      .maybeSingle();
    if (
      invite
      && !invite.accepted_at
      && new Date(invite.expires_at).getTime() > Date.now()
      && invite.email.toLowerCase() === email.toLowerCase()
    ) {
      const { error: inviteJoinErr } = await supabase
        .from("organization_members")
        .insert({ org_id: invite.org_id, user_id: user.id, role: "member" });
      if (inviteJoinErr) {
        console.error("[auth.callback] org_members invite-join failed:", inviteJoinErr.message);
        await trackErrorServer({
          level: "error",
          surface: "web-next",
          message: "org_auto_join_failed",
          route: "/auth/callback",
          user_id: user.id,
          properties: {
            org_id: invite.org_id,
            invite_id: invite.id,
            code: inviteJoinErr.code,
            kind: "invite"
          }
        });
        await emitEventServer({
          event_type: "org_auto_join_failed",
          user_id: user.id,
          properties: {
            org_id: invite.org_id,
            kind: "invite",
            error_message: inviteJoinErr.message
          }
        });
      }
      // Only flip accepted_at if the join succeeded. Flipping accepted_at on
      // a failed insert leaves the invite "consumed" but the user not in the
      // org — strictly worse than the silent-drop case.
      if (!inviteJoinErr) {
        const { error: acceptErr } = await supabase
          .from("organization_invites")
          .update({ accepted_at: new Date().toISOString() })
          .eq("id", invite.id);
        if (acceptErr) {
          console.error("[auth.callback] invite accepted_at update failed:", acceptErr.message);
          await trackErrorServer({
            level: "error",
            surface: "web-next",
            message: "org_auto_join_failed",
            route: "/auth/callback",
            user_id: user.id,
            properties: {
              org_id: invite.org_id,
              invite_id: invite.id,
              code: acceptErr.code,
              kind: "invite_accept_update"
            }
          });
          await emitEventServer({
            event_type: "org_auto_join_failed",
            user_id: user.id,
            properties: {
              org_id: invite.org_id,
              kind: "invite_accept_update",
              error_message: acceptErr.message
            }
          });
        }
      }
    }
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role_slug, not_in_industry")
    .eq("user_id", user.id)
    .maybeSingle();

  const needsOnboarding =
    !profile ||
    (profile.role_slug == null && profile.not_in_industry === false);

  if (needsOnboarding) {
    // #345: carry the return-to THROUGH onboarding so a brand-new user who
    // signed up to open a gated lesson lands on it after finishing their
    // profile, instead of the generic Academy home.
    return NextResponse.redirect(
      `${origin}${withNext("/operations-academy/onboarding", nextSafe)}`
    );
  }

  return NextResponse.redirect(`${origin}${next}`);
}
