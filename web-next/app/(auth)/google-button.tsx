"use client";

import { useState, type ReactElement } from "react";
import { createBrowserClient } from "@/lib/supabase-browser";
import { withNext } from "@/lib/auth/safe-next";

interface GoogleSignInButtonProps {
  label?: string;
  // Same-origin return-to (#345); appended to the /auth/callback redirect so
  // the callback returns the user there post-exchange.
  next?: string | null;
}

/**
 * Launches Supabase's Google OAuth flow. On success the browser returns to
 * /auth/callback which exchanges the code and redirects to `next` (or /profile).
 * Plan 32.5 (post-Phase-32 social-login extension).
 */
export function GoogleSignInButton({
  label = "Continue with Google",
  next,
}: GoogleSignInButtonProps): ReactElement {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick(): Promise<void> {
    setPending(true);
    setError(null);
    try {
      const supabase = createBrowserClient();
      const { error: oauthError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}${withNext("/auth/callback", next)}`,
        },
      });
      if (oauthError) {
        setError(oauthError.message);
        setPending(false);
      }
      // On success Supabase redirects the browser, no further client work.
    } catch (e) {
      setError(e instanceof Error ? e.message : "Google sign-in failed.");
      setPending(false);
    }
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        className="flex w-full items-center justify-center gap-3 rounded-[var(--radius-input)] border border-border bg-bg-elevated px-4 py-2 text-sm font-medium text-text-primary transition hover:border-border-active hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-60"
      >
        <GoogleGlyph />
        <span>{pending ? "Redirecting…" : label}</span>
      </button>
      {error ? (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function GoogleGlyph(): ReactElement {
  return (
    <svg
      aria-hidden="true"
      className="h-4 w-4"
      viewBox="0 0 18 18"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"
        fill="#4285F4"
      />
      <path
        d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z"
        fill="#34A853"
      />
      <path
        d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z"
        fill="#FBBC05"
      />
      <path
        d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z"
        fill="#EA4335"
      />
    </svg>
  );
}
