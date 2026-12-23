"use client";

import { useActionState, type ReactElement } from "react";
import { signUpAction } from "./actions";
import type { AuthActionState } from "../signin/actions";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { GoogleSignInButton } from "../google-button";

const initialState: AuthActionState = { ok: false };

interface SignUpFormProps {
  // Same-origin return-to (#345), validated upstream by safeNext.
  next?: string | null;
}

export function SignUpForm({ next }: SignUpFormProps): ReactElement {
  const [state, formAction, pending] = useActionState(signUpAction, initialState);
  return (
    <div className="space-y-4">
      <GoogleSignInButton label="Sign up with Google" next={next} />
      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center">
          <span className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-bg-base px-2 text-xs uppercase tracking-wider text-text-muted">
            or
          </span>
        </div>
      </div>
      <form action={formAction} className="space-y-4" noValidate>
        {next ? <input type="hidden" name="next" value={next} /> : null}
        <Field label="Email" htmlFor="email" error={state.fieldErrors?.email}>
          <Input id="email" name="email" type="email" autoComplete="email" required />
        </Field>
        <Field label="Password" htmlFor="password" error={state.fieldErrors?.password}>
          <Input id="password" name="password" type="password" autoComplete="new-password" required />
        </Field>
        {state.error ? (
          <p role="alert" className="text-sm text-destructive">{state.error}</p>
        ) : null}
        <Button type="submit" variant="primary" size="md" disabled={pending} className="w-full">
          {pending ? "Creating…" : "Create account"}
        </Button>
      </form>
    </div>
  );
}
