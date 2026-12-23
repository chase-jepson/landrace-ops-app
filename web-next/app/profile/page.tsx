import type { Metadata } from "next";
import Link from "next/link";
import type { ReactElement } from "react";
import { requireUser } from "@/lib/auth/require-user";
import { createServerClient } from "@/lib/supabase-server";
import { ProfileForm, type ProfileFormInitial } from "./profile-form";
import { InviteOrgMember } from "./InviteOrgMember";
import { OrganizationsSection } from "./organizations-section";
import { ContinueLearning } from "./continue-learning";
import { getInProgressCourses } from "@/lib/training/queries";
import type { Dispensary } from "@/components/dispensary-combobox";
import type { Theme } from "@/lib/tokens";

export const metadata: Metadata = {
  title: "Profile"
};

type CatalogView = "table" | "card";
type MarketScanView = "table" | "map";

export default async function ProfilePage(): Promise<ReactElement> {
  const user = await requireUser();
  const supabase = await createServerClient();

  const { data: profile } = await supabase
    .from("user_profiles")
    .select(
      "display_name, theme, home_dispensary_id, catalog_default_view, market_scan_default_view"
    )
    .eq("user_id", user.id)
    .maybeSingle();

  // Plan 29-13: the combobox now search-driven (many dispensaries, many
  // duplicates), so we no longer preload a 500-row list. We only need to
  // hydrate the *currently-saved* dispensary so the trigger displays its
  // label on first paint.
  let selectedDispensary: Dispensary | null = null;
  if (profile?.home_dispensary_id) {
    const { data } = await supabase
      .from("dispensaries")
      .select("id, name, city, state, address")
      .eq("id", profile.home_dispensary_id)
      .maybeSingle();
    selectedDispensary = (data as Dispensary | null) ?? null;
  }

  // Phase 30.1-04 OAR-08: surface the invite-a-teammate UI when the viewer
  // admins at least one org. 30.1 ships a single-org UX (per CONTEXT.md
  // "minimal in 30.1"); the first row wins. A full org picker is deferred
  // to 30.2.
  const { data: adminOrgs } = await supabase
    .from("organization_admins")
    .select("org_id")
    .eq("user_id", user.id);
  const firstAdminOrgId: string | null = adminOrgs?.[0]?.org_id ?? null;

  // #346: courses the user has started but not finished, for the
  // "continue where you left off" section.
  const inProgressCourses = await getInProgressCourses();

  const initialProfile: ProfileFormInitial = {
    display_name: profile?.display_name ?? "",
    theme: (profile?.theme as Theme) ?? "mint-dark",
    home_dispensary_id: profile?.home_dispensary_id ?? null,
    catalog_default_view: (profile?.catalog_default_view as CatalogView) ?? "table",
    market_scan_default_view:
      (profile?.market_scan_default_view as MarketScanView) ?? "table",
  };

  return (
    <div className="max-w-xl space-y-6 py-8">
      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-text-primary">Profile</h1>
        <p className="text-sm text-text-secondary">
          Signed in as <span className="font-mono">{user.email}</span>
        </p>
      </header>
      <ContinueLearning courses={inProgressCourses} />
      <ProfileForm
        initialProfile={initialProfile}
        selectedDispensary={selectedDispensary}
      />
      <p className="text-sm text-text-secondary">
        Looking for your past Market Scan reports? Find them under{" "}
        <Link
          href="/market-scan/my-reports"
          className="font-medium text-mint underline-offset-2 hover:underline"
        >
          Market Scan → My Reports
        </Link>
        .
      </p>
      {firstAdminOrgId ? <InviteOrgMember orgId={firstAdminOrgId} /> : null}
      <OrganizationsSection />
    </div>
  );
}
