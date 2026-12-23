"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { revokeInviteAction } from "@/lib/operations-academy/org/actions/revoke-invite";
import type { OrgInvite } from "@/lib/operations-academy/org/types";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { waitForDom, hasExactText } from "../required-training/wait-for-dom";

interface CancelInviteDialogProps {
  open: boolean;
  onClose: () => void;
  invite: OrgInvite;
}

type Phase = "idle" | "cancelling" | "refreshing";

export function CancelInviteDialog({ open, onClose, invite }: CancelInviteDialogProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  if (!open) return <></>;

  const busy = phase !== "idle";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const formData = new FormData(event.currentTarget);
    setPhase("cancelling");
    const result = await revokeInviteAction(undefined, formData);
    if (!result.ok) {
      setError(result.error ?? "Could not cancel invite.");
      setPhase("idle");
      return;
    }

    setPhase("refreshing");
    router.refresh();
    // Wait until the invitee email row disappears from the members table.
    await waitForDom(() => {
      const table = document.querySelector<HTMLElement>("table");
      return !!table && !hasExactText(invite.email, table);
    });
    onClose();
  }

  const buttonLabel = phase === "cancelling" ? "Cancelling..." : phase === "refreshing" ? "Refreshing..." : "Cancel invite";

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <ModalContent aria-describedby={undefined}>
        <ModalHeader>
          <ModalTitle>Cancel invite</ModalTitle>
        </ModalHeader>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <input type="hidden" name="invite_id" value={invite.id} />
          <p className="text-sm text-text-primary">
            Cancel the pending invite to <strong>{invite.email}</strong>? The seat will be freed and the invite link will stop working.
          </p>
          {error ? (
            <p className="text-xs text-destructive" role="alert">{error}</p>
          ) : null}
          <ModalFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Keep invite
            </Button>
            <Button type="submit" variant="destructive" size="sm" disabled={busy}>
              {buttonLabel}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
