/**
 * /auth/accept-invite — invite acceptance landing page.
 *
 * Token mechanics (v1):
 *   - A Supabase magic-link email points to /auth/callback?code=...&invite_id=...
 *   - The callback (app/auth/callback/route.ts) exchanges the code for a session
 *     and then redirects here: /auth/accept-invite?invite_id=<uuid>
 *   - This page reads invite_id from the URL and renders the accept form.
 *
 * Unauthenticated path (v1 cut):
 *   The plan specifies a v1 cut: if the user is not yet authenticated (e.g.
 *   they clicked a link in a fresh browser), redirect them to /signin with a
 *   `next` param so they come back after signing in. An inline password/signup
 *   form is deferred to a follow-up phase.
 */
import { redirect } from "next/navigation";
import { createServiceRoleClient } from "@/lib/supabase-service-role";
import { AcceptInviteForm } from "./accept-invite-form";

interface PageProps {
  searchParams: Promise<{ invite_id?: string }>;
}

export default async function AcceptInvitePage({ searchParams }: PageProps) {
  const { invite_id } = await searchParams;

  if (!invite_id) {
    redirect("/operations-academy");
  }

  // Load the invite using the service-role client so we can read it even if
  // the visitor is not yet authenticated.
  const serviceClient = createServiceRoleClient();
  const { data: inviteData } = await serviceClient
    .from("organization_invites")
    .select("id, org_id, email, expires_at, accepted_at")
    .eq("id", invite_id)
    .maybeSingle();

  // Invite not found or revoked.
  if (!inviteData) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">Invite not found</h1>
          <p className="mt-2 text-sm text-text-muted">
            This invite link is invalid or has been revoked. Ask your admin to send a new one.
          </p>
        </div>
      </div>
    );
  }

  const invite = inviteData as {
    id: string;
    org_id: string;
    email: string;
    expires_at: string;
    accepted_at: string | null;
  };

  // Already accepted — go straight to the academy.
  if (invite.accepted_at) {
    redirect("/operations-academy");
  }

  // Expired invite.
  if (new Date(invite.expires_at) <= new Date()) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-semibold text-text-primary">Invite expired</h1>
          <p className="mt-2 text-sm text-text-muted" data-testid="expired-message">
            This invite has expired. Ask your admin to send a new one.
          </p>
        </div>
      </div>
    );
  }

  // Look up org name for the confirmation UI.
  const { data: orgData } = await serviceClient
    .from("organizations")
    .select("name")
    .eq("id", invite.org_id)
    .maybeSingle();
  const orgName = (orgData as { name: string } | null)?.name ?? "your organization";

  // Note: we no longer check authentication on the server here. Supabase
  // invite emails redirect with the access token in the URL fragment
  // (#access_token=...), which is never sent to the server. The
  // AcceptInviteForm is a client component that consumes the fragment via
  // the Supabase JS client and then drives the password-set + accept flow.
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="max-w-md w-full flex flex-col gap-6">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-text-primary">Welcome to the team</h1>
          <p className="mt-2 text-sm text-text-muted">
            Finish setting up your account to join <strong>{orgName}</strong>.
          </p>
        </div>
        <AcceptInviteForm inviteId={invite_id} orgName={orgName} />
      </div>
    </div>
  );
}
