"use client";

import { useActionState, useState, type ReactElement } from "react";
import {
  Modal,
  ModalContent,
  ModalHeader,
  ModalTitle,
  ModalFooter
} from "@/components/ui/modal";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createOrgAction } from "@/lib/operations-academy/org/actions/create-org";
import type { ActionResult } from "@/lib/operations-academy/org/types";

interface Props {
  open: boolean;
  onClose: () => void;
}

const initialState: ActionResult = { ok: false, error: "" };

export function CreateOrgDialog({ open, onClose }: Props): ReactElement {
  const [state, formAction, pending] = useActionState(createOrgAction, initialState);
  const [stores, setStores] = useState<string[]>([""]);

  return (
    <Modal open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <ModalContent>
        <ModalHeader>
          <ModalTitle>Create your organization</ModalTitle>
        </ModalHeader>

        <form action={formAction} className="flex flex-col gap-4" noValidate>
          <Field
            label="Organization name"
            htmlFor="org-name"
            error={"fieldErrors" in state ? state.fieldErrors?.name : undefined}
          >
            <Input id="org-name" name="name" required maxLength={120} autoFocus />
          </Field>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-medium text-text-secondary">Stores (1 or more)</span>
            {stores.map((s, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Input
                  name="store_names"
                  value={s}
                  onChange={(e) => {
                    const next = [...stores];
                    next[idx] = e.target.value;
                    setStores(next);
                  }}
                  placeholder={`Store ${idx + 1}`}
                  maxLength={120}
                  className="flex-1"
                />
                {stores.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove store ${idx + 1}`}
                    onClick={() => {
                      setStores(stores.filter((_, i) => i !== idx));
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setStores([...stores, ""])}
            >
              + Add another store
            </Button>
            {"fieldErrors" in state && state.fieldErrors?.stores ? (
              <p role="alert" className="text-xs text-destructive">
                {state.fieldErrors.stores}
              </p>
            ) : null}
          </div>

          {"error" in state && state.error && !("fieldErrors" in state && state.fieldErrors) ? (
            <div role="alert" className="text-sm text-destructive">
              {state.error}
            </div>
          ) : null}

          <ModalFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Creating…" : "Create organization"}
            </Button>
          </ModalFooter>

          <p className="text-xs text-text-secondary">
            Your organization starts with 0 seats. Buy seats after creating.
          </p>
        </form>
      </ModalContent>
    </Modal>
  );
}
