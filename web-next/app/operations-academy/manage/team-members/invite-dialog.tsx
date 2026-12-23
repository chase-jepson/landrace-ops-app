"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { inviteMemberAction } from "@/lib/operations-academy/org/actions/invite-member";
import type {
  OrgRoleWithRequiredCourses,
  OrgStore,
  SeatMath,
} from "@/lib/operations-academy/org/types";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { waitForDom, hasExactText } from "../required-training/wait-for-dom";

interface InviteDialogProps {
  open: boolean;
  onClose: () => void;
  seats: SeatMath;
  roles: OrgRoleWithRequiredCourses[];
  stores: OrgStore[];
}

export function InviteDialog({
  open,
  onClose,
  seats,
  roles,
  stores,
}: InviteDialogProps): ReactElement {
  return (
    <Modal open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <ModalContent aria-describedby={undefined}>
        <ModalHeader>
          <ModalTitle>Invite member</ModalTitle>
        </ModalHeader>

        {seats.available <= 0 ? (
          <OutOfSeats />
        ) : (
          <InviteForm
            roles={roles}
            stores={stores}
            onClose={onClose}
          />
        )}
      </ModalContent>
    </Modal>
  );
}

function OutOfSeats(): ReactElement {
  return (
    <div className="flex flex-col gap-4 py-2">
      <p className="text-sm text-text-secondary">
        Out of seats. Buy more in Settings.
      </p>
      <Button asChild variant="primary" size="md">
        <Link href="/operations-academy/manage/org-settings">Go to Settings</Link>
      </Button>
    </div>
  );
}

interface InviteFormProps {
  roles: OrgRoleWithRequiredCourses[];
  stores: OrgStore[];
  onClose: () => void;
}

type Phase = "idle" | "sending" | "refreshing";

function InviteForm({ roles, stores, onClose }: InviteFormProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const router = useRouter();

  const busy = phase !== "idle";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "").trim();

    setPhase("sending");
    const result = await inviteMemberAction(undefined, formData);
    if (!result.ok) {
      setError(result.error ?? "Could not send invite.");
      setFieldErrors(result.fieldErrors ?? {});
      setPhase("idle");
      return;
    }

    // invite-member returns ok:true with a warning when the
    // membership grant landed but the courtesy notification email failed
    // to send. Surface that to the org admin before auto-closing — silently
    // dropping it means the new member never gets notified.
    if (result.warning) {
      window.alert(result.warning);
    }

    setPhase("refreshing");
    router.refresh();
    // Wait until the invitee's email shows up in the members table — the
    // server insert appends a pending-invite row keyed by email. Re-query
    // the table on each tick because Next swaps the element wholesale.
    await waitForDom(() => {
      const table = document.querySelector<HTMLElement>("table");
      return !!table && hasExactText(email, table);
    });
    onClose();
  }

  const buttonLabel = phase === "sending" ? "Sending..." : phase === "refreshing" ? "Refreshing..." : "Send invite";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4 py-2">
      <p className="text-xs text-text-muted">
        Once accepted, this seat is consumed permanently.
      </p>

      <Field label="Email" required error={fieldErrors["email"]}>
        <Input
          type="email"
          name="email"
          placeholder="member@example.com"
          required
          autoComplete="email"
        />
      </Field>

      <Field label="Role" error={fieldErrors["role_slug"]}>
        <select
          name="role_slug"
          className="h-10 w-full rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 text-sm text-text-primary focus:border-mint-glow focus:outline-none focus:shadow-[0_0_0_3px_var(--mint-dim)]"
        >
          <option value="">Unassigned</option>
          {roles.map((r) => (
            <option key={r.slug} value={r.slug}>
              {r.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Stores" required error={fieldErrors["store_ids"]}>
        <div
          className="flex flex-col gap-1.5 rounded-[var(--radius-input)] border border-border bg-bg-elevated p-3"
          role="group"
          aria-label="Store selection"
        >
          {stores.length === 0 ? (
            <p className="text-xs text-text-muted">No stores configured.</p>
          ) : (
            stores.map((s) => (
              <label
                key={s.id}
                className="flex cursor-pointer items-center gap-2 text-sm text-text-primary"
              >
                <input
                  type="checkbox"
                  name="store_ids"
                  value={s.id}
                  className="h-4 w-4 accent-mint"
                />
                {s.name}
              </label>
            ))
          )}
        </div>
      </Field>

      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}

      <ModalFooter>
        <Button type="button" variant="ghost" size="md" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="md" disabled={busy}>
          {buttonLabel}
        </Button>
      </ModalFooter>
    </form>
  );
}
