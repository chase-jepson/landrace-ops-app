"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { deleteRoleAction } from "@/lib/operations-academy/org/actions/delete-role";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalFooter,
} from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { waitForDom, hasExactText } from "./wait-for-dom";

interface RoleDeleteDialogProps {
  open: boolean;
  onClose: () => void;
  role: OrgRoleWithRequiredCourses;
}

type Phase = "idle" | "deleting" | "refreshing";

export function RoleDeleteDialog({ open, onClose, role }: RoleDeleteDialogProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const router = useRouter();

  if (!open) return <></>;

  const busy = phase !== "idle";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const formData = new FormData(event.currentTarget);
    setPhase("deleting");
    const result = await deleteRoleAction(undefined, formData);
    if (!result.ok) {
      setError(result.error ?? "Could not delete.");
      setPhase("idle");
      return;
    }

    setPhase("refreshing");
    router.refresh();
    // Wait until the deleted role's name disappears from the table. Re-query
    // the table on each check (Next swaps the element during RSC refresh,
    // so a captured ref goes stale). The dialog itself still shows the name,
    // so we scope the text search to the table region only.
    await waitForDom(() => {
      const table = document.querySelector<HTMLElement>("table");
      return !!table && !hasExactText(role.name, table);
    });
    onClose();
  }

  const buttonLabel = phase === "deleting" ? "Deleting..." : phase === "refreshing" ? "Refreshing..." : "Delete";

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <ModalContent aria-describedby={undefined}>
        <ModalHeader>
          <ModalTitle>Delete role</ModalTitle>
        </ModalHeader>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <input type="hidden" name="role_id" value={role.id} />
          <p className="text-sm text-text-primary">
            Delete the <strong>{role.name}</strong> role? This cannot be undone.
          </p>
          {error ? (
            <p className="text-xs text-destructive" role="alert">{error}</p>
          ) : null}
          <ModalFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancel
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
