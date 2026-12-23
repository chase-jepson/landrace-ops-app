"use client";

import { useActionState, useState, type ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { RolePicker } from "@/components/operations-academy/training/RolePicker";
import { submitRoleAction, type OnboardingActionState } from "./actions";

const initialState: OnboardingActionState = { ok: false };

interface OnboardingFormProps {
  initialDisplayName?: string;
  // Same-origin return-to (#345), passed through to submitRoleAction so a
  // brand-new user lands on the lesson they signed up to open.
  next?: string | null;
}

/**
 * Client form wrapper for the onboarding page. Holds the RolePicker selection
 * locally and writes it to a hidden `role_slug` input so the server action
 * receives it via FormData. Errors surface via `state.fieldErrors` (Zod) or
 * `state.error` (supabase / auth failures).
 */
export function OnboardingForm({ initialDisplayName, next }: OnboardingFormProps): ReactElement {
  const [state, formAction, pending] = useActionState(submitRoleAction, initialState);
  const [selectedRole, setSelectedRole] = useState<string | null>(null);

  return (
    <form action={formAction} className="flex flex-col gap-6" noValidate>
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field
        label="Display name"
        htmlFor="display_name"
        helper="The name that appears on your certificate."
        error={state.fieldErrors?.display_name}
      >
        <Input
          id="display_name"
          name="display_name"
          type="text"
          required
          maxLength={80}
          defaultValue={initialDisplayName}
          autoComplete="name"
          variant={state.fieldErrors?.display_name ? "error" : undefined}
        />
      </Field>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-text-secondary">Role</span>
        <RolePicker selected={selectedRole} onSelect={setSelectedRole} />
        <input type="hidden" name="role_slug" value={selectedRole ?? ""} />
        {state.fieldErrors?.role_slug ? (
          <p role="alert" className="text-xs text-destructive">
            {state.fieldErrors.role_slug}
          </p>
        ) : null}
      </div>

      {state.error ? (
        <div
          role="alert"
          className="rounded-[var(--radius-input)] border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {state.error}
        </div>
      ) : null}

      <Button
        type="submit"
        variant="primary"
        size="md"
        disabled={pending || !selectedRole}
        className="w-full"
      >
        {pending ? "Saving…" : "Continue"}
      </Button>
    </form>
  );
}
