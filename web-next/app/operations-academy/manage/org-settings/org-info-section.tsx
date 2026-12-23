"use client";

import { useActionState, type ReactElement } from "react";
import { updateOrgSettingsAction } from "@/lib/operations-academy/org/actions/update-org-settings";
import type { ActionResult } from "@/lib/operations-academy/org/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

interface OrgInfoSectionProps {
  orgName: string;
}

const initialState: ActionResult | undefined = undefined;

export function OrgInfoSection({ orgName }: OrgInfoSectionProps): ReactElement {
  const [state, formAction, pending] = useActionState(updateOrgSettingsAction, initialState);

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">Organization info</h3>
      <form action={formAction} className="flex flex-col gap-4">
        <Field label="Organization name" required>
          <Input
            name="name"
            defaultValue={orgName}
            placeholder="Your organization name"
            aria-invalid={!!state && !state.ok && !!(state as { fieldErrors?: Record<string, string> }).fieldErrors?.name}
          />
        </Field>
        {state && !state.ok && (state as { fieldErrors?: Record<string, string> }).fieldErrors?.name ? (
          <p className="text-xs text-destructive" role="alert">
            {(state as { fieldErrors?: Record<string, string> }).fieldErrors!.name}
          </p>
        ) : null}

        {state && !state.ok && !(state as { fieldErrors?: Record<string, string> }).fieldErrors ? (
          <p className="text-xs text-destructive" role="alert">{state.error}</p>
        ) : null}
        {state?.ok === true ? (
          <p className="text-xs text-mint" role="status">Settings saved.</p>
        ) : null}

        <div className="flex justify-end">
          <Button type="submit" variant="primary" size="sm" disabled={pending}>
            {pending ? "Saving..." : "Save"}
          </Button>
        </div>
      </form>
    </section>
  );
}
