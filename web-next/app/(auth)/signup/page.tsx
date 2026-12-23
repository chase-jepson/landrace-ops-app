import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Link } from "@/components/ui/link";
import { SignUpForm } from "./signup-form";
import { safeNext, withNext } from "@/lib/auth/safe-next";

export const metadata: Metadata = {
  title: "Create account"
};

interface PageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function SignUpPage({ searchParams }: PageProps): Promise<ReactElement> {
  const { next } = await searchParams;
  const safe = safeNext(next);
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-text-primary">Create account</h1>
        <p className="text-sm text-text-secondary">
          Use your work email. We&apos;ll send a confirmation link.
        </p>
      </div>
      <SignUpForm next={safe} />
      <p className="text-sm text-text-secondary">
        Already have an account?{" "}
        {/* Carry next through so the return-to survives switching to signin. */}
        <Link href={withNext("/signin", safe)} variant="inline">Sign in</Link>
      </p>
    </div>
  );
}
