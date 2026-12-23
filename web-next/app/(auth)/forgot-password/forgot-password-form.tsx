"use client";

import { useActionState, type ReactElement } from "react";
import { forgotPasswordAction, type ForgotPasswordState } from "./actions";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Link } from "@/components/ui/link";

const initialState: ForgotPasswordState = { ok: false };

export function ForgotPasswordForm(): ReactElement {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, initialState);

  // Always-success messaging: we don't tell the user whether the email
  // matched a row, to avoid leaking which addresses are registered.
  if (state.ok) {
    const continueHref = state.email
      ? `/auth/reset-password?email=${encodeURIComponent(state.email)}`
      : "/auth/reset-password";
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-[var(--radius-card)] border border-border bg-bg-elevated px-4 py-4 text-sm text-text-secondary"
      >
        <p>
          If that email is tied to a Landrace Ops account, we just sent you a 6-digit code.
          Check your inbox.
        </p>
        <p>
          <Link href={continueHref} variant="inline">Continue to set a new password →</Link>
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4" noValidate>
      <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </Field>
      {state.error ? (
        <p role="alert" className="text-sm text-destructive">{state.error}</p>
      ) : null}
      <Button type="submit" variant="primary" size="md" disabled={pending} className="w-full">
        {pending ? "Sending…" : "Send reset link"}
      </Button>
    </form>
  );
}
