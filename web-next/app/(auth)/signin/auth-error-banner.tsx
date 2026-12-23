"use client";

import { useEffect, useState, type ReactElement } from "react";

/**
 * Surfaces auth-flow errors that arrive via either query string (server-
 * visible) or URL fragment (client-only). Supabase's invite/magic-link
 * flow puts failure details in the fragment (#error_code=otp_expired&...),
 * which the server never sees, so /auth/callback redirects to /signin
 * with the original fragment preserved. This banner reads both sources
 * and shows a friendly message.
 */

interface Props {
  /** The `?error=` query param read on the server. */
  serverError: string | null;
}

interface ErrorState {
  title: string;
  body: string;
}

function classify(serverError: string | null, fragmentParams: URLSearchParams): ErrorState | null {
  const fragErrorCode = fragmentParams.get("error_code");
  const fragError = fragmentParams.get("error");

  if (fragErrorCode === "otp_expired" || fragError === "access_denied") {
    return {
      title: "Invite link expired",
      body: "This invite link has expired or already been used. Ask your admin to send a new one."
    };
  }

  if (serverError === "missing_code") {
    return {
      title: "Sign-in link invalid",
      body: "The link you followed is missing or has already been used. If this was an invite, ask your admin to resend it."
    };
  }

  if (serverError) {
    return {
      title: "Sign-in error",
      body: "Something went wrong with your sign-in link. Try again or contact your admin."
    };
  }

  return null;
}

export function AuthErrorBanner({ serverError }: Props): ReactElement | null {
  const [state, setState] = useState<ErrorState | null>(() =>
    classify(serverError, new URLSearchParams())
  );

  useEffect(() => {
    const fragment = window.location.hash.startsWith("#")
      ? window.location.hash.slice(1)
      : "";
    const fragmentParams = new URLSearchParams(fragment);
    const classified = classify(serverError, fragmentParams);
    setState(classified);
  }, [serverError]);

  if (!state) return null;

  return (
    <div
      role="alert"
      className="rounded-[var(--radius-card)] border border-destructive/30 bg-destructive/10 px-4 py-3"
    >
      <p className="text-sm font-medium text-destructive">{state.title}</p>
      <p className="mt-1 text-sm text-text-secondary">{state.body}</p>
    </div>
  );
}
