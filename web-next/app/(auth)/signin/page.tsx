import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Link } from "@/components/ui/link";
import { SignInForm } from "./signin-form";
import { AuthErrorBanner } from "./auth-error-banner";
import { safeNext, withNext } from "@/lib/auth/safe-next";

export const metadata: Metadata = {
  title: "Sign in"
};

interface PageProps {
  searchParams: Promise<{ error?: string; next?: string }>;
}

export default async function SignInPage({ searchParams }: PageProps): Promise<ReactElement> {
  const { error, next } = await searchParams;
  const safe = safeNext(next);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-text-primary">Sign in</h1>
        <p className="text-sm text-text-secondary">
          Welcome back. Enter your email and password to continue.
        </p>
      </div>
      <AuthErrorBanner serverError={error ?? null} />
      <SignInForm next={safe} />
      <p className="text-sm text-text-secondary">
        Don&apos;t have an account?{" "}
        {/* Carry next through so the return-to survives switching to signup. */}
        <Link href={withNext("/signup", safe)} variant="inline">Create one</Link>
      </p>
    </div>
  );
}
