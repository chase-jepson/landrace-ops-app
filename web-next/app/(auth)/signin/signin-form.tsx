"use client";

import { useActionState, type ReactElement } from "react";
import { signInAction, type AuthActionState } from "./actions";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Link } from "@/components/ui/link";
import { GoogleSignInButton } from "../google-button";

const initialState: AuthActionState = { ok: false };

interface SignInFormProps {
  // Same-origin path to return to after auth (#345). Already validated by the
  // page via safeNext; passed to the action as a hidden field + to OAuth.
  next?: string | null;
}

export function SignInForm({ next }: SignInFormProps): ReactElement {
  const [state, formAction, pending] = useActionState(signInAction, initialState);
  return (
    <div className="space-y-4">
      <GoogleSignInButton label="Continue with Google" next={next} />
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
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        <div className="text-right">
          <Link href="/forgot-password" variant="inline" className="text-xs">
            Forgot password?
          </Link>
        </div>
        {state.error ? (
          <p role="alert" className="text-sm text-destructive">{state.error}</p>
        ) : null}
        <Button type="submit" variant="primary" size="md" disabled={pending} className="w-full">
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>
    </div>
  );
}
