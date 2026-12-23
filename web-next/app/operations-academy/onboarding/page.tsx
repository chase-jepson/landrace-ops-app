import { redirect } from "next/navigation";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import { requireUser } from "@/lib/auth/require-user";
import { createServerClient } from "@/lib/supabase-server";
import { safeNext } from "@/lib/auth/safe-next";
import { OnboardingForm } from "./onboarding-form";

export const metadata: Metadata = {
  title: "Welcome to Operations Academy"
};

interface OnboardingPageProps {
  searchParams: Promise<{ next?: string }>;
}

/**
 * First-login onboarding page (Phase 30 Plan 30-04).
 *
 * - `requireUser()` guards the page (redirects to /signin when unauth).
 * - Skips-if-complete: if the profile already has a `role_slug` OR
 *   `not_in_industry=true`, redirect to /operations-academy.
 * - Otherwise render the OnboardingForm which collects display_name + role.
 */
export default async function OnboardingPage({ searchParams }: OnboardingPageProps): Promise<ReactElement> {
  const user = await requireUser();
  const { next } = await searchParams;
  // #345: return-to that survived signup -> verify -> callback -> onboarding.
  const safe = safeNext(next);
  const supabase = await createServerClient();
  const { data: profile } = await supabase
    .from("user_profiles")
    .select("role_slug, not_in_industry, display_name")
    .eq("user_id", user.id)
    .maybeSingle();

  if (profile && (profile.role_slug != null || profile.not_in_industry === true)) {
    // Already onboarded: honor the return-to if present, else the Academy home.
    redirect(safe ?? "/operations-academy");
  }

  return (
    <main className="mx-auto mt-24 mb-16 w-full max-w-md px-4">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold text-text-primary">
          {"What's your role?"}
        </h1>
        <p className="mt-2 text-sm text-text-secondary">
          {"We'll recommend a learning path. You can change this anytime."}
        </p>
      </header>
      <OnboardingForm initialDisplayName={profile?.display_name ?? ""} next={safe} />
    </main>
  );
}
