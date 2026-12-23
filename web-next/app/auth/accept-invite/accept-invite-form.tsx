"use client";

import { useEffect, useState, type FormEvent, type ReactElement } from "react";
import { useRouter } from "next/navigation";
import { createBrowserClient } from "@supabase/ssr";
import { acceptInviteAction } from "@/lib/operations-academy/org/actions/accept-invite";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

interface AcceptInviteFormProps {
  inviteId: string;
  orgName: string;
}

type Phase =
  | "checking"      // initial: are we authed via the URL fragment?
  | "set-password"  // unauthed-but-just-arrived-from-invite-email: set a password
  | "accepting"     // submitting password + accept-invite action
  | "done"          // accept succeeded, redirect imminent
  | "error";

/**
 * Invite acceptance flow on the client.
 *
 * Why client-side: Supabase invite emails redirect to a URL with the access
 * token in the URL *fragment* (#access_token=...). Browsers strip fragments
 * before sending requests to the server, so server-side auth.getUser() can
 * never see this session. The Supabase JS client running in the browser
 * does parse the fragment automatically on mount, materializing a session
 * we can then use to set the user's password and accept the invite.
 *
 * Three phases the user can land in:
 *   1. checking  — we just mounted; let Supabase parse the fragment.
 *   2. set-password — getSession() returned a user; show password fields.
 *   3. error — no session and no fragment; the link is stale or wrong.
 */
export function AcceptInviteForm({ inviteId, orgName }: AcceptInviteFormProps): ReactElement {
  const [phase, setPhase] = useState<Phase>("checking");
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const router = useRouter();

  // Supabase browser client. Build it lazily on mount so SSR doesn't try.
  // It auto-detects access tokens in the URL fragment via detectSessionInUrl
  // (the default), so by the time getSession() resolves, the user has a
  // session if the fragment was valid.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const supabase = createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      );

      // Give the JS client a tick to consume the fragment.
      await new Promise((r) => setTimeout(r, 50));

      const { data: { session } } = await supabase.auth.getSession();
      if (cancelled) return;

      if (session?.user) {
        setPhase("set-password");
      } else {
        setPhase("error");
        setError(
          "This invite link is invalid or has already been used. Ask your admin to send a new one.",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== passwordConfirm) {
      setError("Passwords do not match.");
      return;
    }

    setPhase("accepting");

    const supabase = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    );

    // Step 1: set the password on the freshly-created user.
    const { error: pwErr } = await supabase.auth.updateUser({ password });
    if (pwErr) {
      setError(pwErr.message);
      setPhase("set-password");
      return;
    }

    // Step 2: call the server action to insert the membership + stamp the
    // invite as accepted. This needs the cookie-bound session, which the
    // Supabase JS client wrote when it consumed the fragment.
    const formData = new FormData();
    formData.append("invite_id", inviteId);
    const result = await acceptInviteAction(undefined, formData);

    if (result?.ok === false) {
      setError(result.error ?? "Could not accept invite.");
      setPhase("set-password");
      return;
    }

    setPhase("done");
    router.push("/operations-academy");
  }

  if (phase === "checking") {
    return (
      <div className="text-center text-sm text-text-secondary">
        Checking your invite...
      </div>
    );
  }

  if (phase === "error") {
    return (
      <div className="rounded-[var(--radius-card)] bg-destructive/10 px-4 py-3 text-sm text-destructive" role="alert">
        {error ?? "Something went wrong."}
      </div>
    );
  }

  const busy = phase === "accepting" || phase === "done";

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary text-center">
        Set a password to finish joining <strong>{orgName}</strong>.
      </p>

      <Field label="Password" required>
        <Input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="At least 8 characters"
        />
      </Field>

      <Field label="Confirm password" required>
        <Input
          type="password"
          value={passwordConfirm}
          onChange={(e) => setPasswordConfirm(e.target.value)}
          required
          minLength={8}
          autoComplete="new-password"
        />
      </Field>

      {error ? (
        <p className="rounded-[var(--radius-card)] bg-destructive/10 px-4 py-2 text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <Button type="submit" variant="primary" size="md" disabled={busy}>
        {phase === "accepting" ? "Accepting..." : phase === "done" ? "Redirecting..." : "Accept invitation"}
      </Button>
    </form>
  );
}
