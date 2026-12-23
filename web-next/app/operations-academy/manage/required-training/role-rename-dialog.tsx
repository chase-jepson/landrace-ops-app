"use client";

import { useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { updateRoleAction } from "@/lib/operations-academy/org/actions/update-role";
import type { OrgRoleWithRequiredCourses } from "@/lib/operations-academy/org/types";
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
import { waitForDom, hasExactText } from "./wait-for-dom";

interface RoleRenameDialogProps {
  open: boolean;
  onClose: () => void;
  role: OrgRoleWithRequiredCourses;
}

type Phase = "idle" | "saving" | "refreshing";

export function RoleRenameDialog({ open, onClose, role }: RoleRenameDialogProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const router = useRouter();

  if (!open) return <></>;

  const busy = phase !== "idle";

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setFieldErrors({});

    const formData = new FormData(event.currentTarget);
    const newName = String(formData.get("name") ?? "").trim();

    setPhase("saving");
    const result = await updateRoleAction(undefined, formData);
    if (!result.ok) {
      setError(result.error ?? "Could not save.");
      setFieldErrors(result.fieldErrors ?? {});
      setPhase("idle");
      return;
    }

    // If the user didn't actually change the name, just close — no refresh
    // needed and no DOM change to wait for.
    if (newName === role.name) {
      onClose();
      return;
    }

    setPhase("refreshing");
    router.refresh();
    // Wait until the new name appears as exact text somewhere on the page
    // (the matrix row will re-render with the renamed role). Falls back to
    // a 5s safety timeout if the wait never resolves.
    await waitForDom(() => hasExactText(newName));
    onClose();
  }

  const buttonLabel = phase === "saving" ? "Saving..." : phase === "refreshing" ? "Refreshing..." : "Save";

  return (
    <Modal open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <ModalContent aria-describedby={undefined}>
        <ModalHeader>
          <ModalTitle>Rename role</ModalTitle>
        </ModalHeader>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <input type="hidden" name="role_id" value={role.id} />

          <Field label="Role name" required>
            <Input
              name="name"
              defaultValue={role.name}
              placeholder="e.g. Budtender"
              aria-invalid={!!fieldErrors.name}
            />
          </Field>
          {fieldErrors.name ? (
            <p className="text-xs text-destructive" role="alert">{fieldErrors.name}</p>
          ) : null}
          {error ? (
            <p className="text-xs text-destructive" role="alert">{error}</p>
          ) : null}

          <ModalFooter>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" disabled={busy}>
              {buttonLabel}
            </Button>
          </ModalFooter>
        </form>
      </ModalContent>
    </Modal>
  );
}
