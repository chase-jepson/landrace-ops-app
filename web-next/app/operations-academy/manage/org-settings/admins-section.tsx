"use client";

import { useActionState, type ReactElement } from "react";
import { promoteAdminAction } from "@/lib/operations-academy/org/actions/promote-admin";
import { demoteAdminAction } from "@/lib/operations-academy/org/actions/demote-admin";
import type { OrgMember, ActionResult } from "@/lib/operations-academy/org/types";
import { Button } from "@/components/ui/button";

interface AdminsSectionProps {
  currentUserId: string;
  adminUserIds: string[];
  members: OrgMember[];
}

const initialState: ActionResult | undefined = undefined;

export function AdminsSection({
  currentUserId,
  adminUserIds,
  members,
}: AdminsSectionProps): ReactElement {
  const adminSet = new Set(adminUserIds);
  const admins = members.filter((m) => adminSet.has(m.userId));
  const nonAdmins = members.filter((m) => !adminSet.has(m.userId));

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Admins</h3>

      <div className="rounded-[var(--radius-card)] border border-border divide-y divide-border">
        {admins.map((admin) => (
          <AdminRow
            key={admin.userId}
            member={admin}
            isSelf={admin.userId === currentUserId}
          />
        ))}
        {admins.length === 0 ? (
          <div className="px-4 py-4 text-sm text-text-muted text-center">No admins found.</div>
        ) : null}
      </div>

      {nonAdmins.length > 0 ? (
        <>
          <h4 className="text-xs font-medium text-text-secondary mt-2">Promote to admin</h4>
          <div className="rounded-[var(--radius-card)] border border-border divide-y divide-border">
            {nonAdmins.map((member) => (
              <PromoteRow key={member.userId} member={member} />
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}

function AdminRow({
  member,
  isSelf,
}: {
  member: OrgMember;
  isSelf: boolean;
}): ReactElement {
  const [state, formAction, pending] = useActionState(demoteAdminAction, initialState);
  const displayName = member.displayName ?? member.email ?? member.userId;

  return (
    <div className="flex items-center justify-between px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-sm">{displayName}</span>
        {isSelf ? <span className="text-xs text-text-muted">(you)</span> : null}
      </div>
      <div className="flex flex-col items-end gap-0.5">
        {!isSelf ? (
          <form action={formAction}>
            <input type="hidden" name="user_id" value={member.userId} />
            <Button type="submit" variant="ghost" size="sm" disabled={pending}>
              {pending ? "Demoting..." : "Demote"}
            </Button>
          </form>
        ) : null}
        {state && !state.ok ? (
          <p className="text-xs text-destructive" role="alert">{state.error}</p>
        ) : null}
      </div>
    </div>
  );
}

function PromoteRow({ member }: { member: OrgMember }): ReactElement {
  const [state, formAction, pending] = useActionState(promoteAdminAction, initialState);
  const displayName = member.displayName ?? member.email ?? member.userId;

  return (
    <div className="flex items-center justify-between px-4 py-3">
      <span className="text-sm">{displayName}</span>
      <div className="flex flex-col items-end gap-0.5">
        <form action={formAction}>
          <input type="hidden" name="user_id" value={member.userId} />
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Promoting..." : "Promote to admin"}
          </Button>
        </form>
        {state && !state.ok ? (
          <p className="text-xs text-destructive" role="alert">{state.error}</p>
        ) : null}
      </div>
    </div>
  );
}
