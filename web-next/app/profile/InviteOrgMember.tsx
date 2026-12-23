"use client";

import { useActionState, type ReactElement } from "react";
import { inviteOrgMember, type InviteActionState } from "./invite-org-member-action";

interface InviteOrgMemberProps {
  orgId: string;
}

const initial: InviteActionState = { ok: false };

/**
 * Phase 30.1-04 OAR-08: minimal one-input invite UI on /profile.
 *
 * Uses the React 19 useActionState hook from "react". Canonical reference
 * in this codebase: web-next/app/operations-academy/onboarding/onboarding-form.tsx
 * line 23.
 *
 * Single-org UX in 30.1: the parent passes the first org the viewer admins.
 * Multi-org pickers are deferred to 30.2 per CONTEXT.md "minimal in 30.1".
 */
export function InviteOrgMember({ orgId }: InviteOrgMemberProps): ReactElement {
  const [state, formAction, pending] = useActionState(inviteOrgMember, initial);

  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5">
      <h2 className="text-sm font-medium text-text-primary">Invite a teammate</h2>
      <p className="mt-1 text-xs text-text-secondary">
        Send a magic link. Off-domain emails accept the invite to join your org.
      </p>
      <form action={formAction} className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input type="hidden" name="org_id" value={orgId} />
        <input
          type="email"
          name="email"
          required
          placeholder="teammate@example.com"
          className="flex-1 rounded-[var(--radius-input)] border border-border bg-bg-base px-3 py-2 text-sm text-text-primary"
        />
        <button
          type="submit"
          disabled={pending}
          className="inline-flex items-center justify-center rounded-[var(--radius-pill)] bg-mint px-4 py-2 text-sm font-medium text-bg-base hover:bg-mint/90 disabled:opacity-60"
        >
          {pending ? "Sending..." : "Send invite"}
        </button>
      </form>
      {state.ok ? (
        <p className="mt-2 text-xs text-mint">Invite sent.</p>
      ) : state.error ? (
        <p className="mt-2 text-xs text-red-400">{state.error}</p>
      ) : state.fieldErrors?.email ? (
        <p className="mt-2 text-xs text-red-400">{state.fieldErrors.email}</p>
      ) : null}
    </section>
  );
}
