import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listReferenceGuides } from "@/lib/api";
import type { AcademyArticle } from "@/components/AcademySection";
import { AcademySearchableList } from "@/components/AcademySearchableList";
import { ContentNotIncluded } from "@/components/operations-academy/content-not-included";
import { ACADEMY_SECTIONS, descriptionForSlug } from "@/lib/academy-sections";
import { requireAdmin } from "@/lib/admin/auth";
import { createServerClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export const metadata: Metadata = {
  title: "References, Operations Academy"
};

export default async function ReferencesPage(): Promise<ReactElement> {
  // 2026-04-29: reference library is admin-only. requireAdmin() throws
  // notFound() (404, not 403) for non-admins, matching the rest of the
  // admin surface — see lib/admin/auth.ts.
  await requireAdmin();
  const supabase = await createServerClient();
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) notFound();

  const { data: guides } = await listReferenceGuides(accessToken);
  const bySlug = new Map(guides.map((g) => [g.slug, g]));

  // Plan 29-14: build each section's article list from ACADEMY_SECTIONS
  // mapping. Articles not in bySlug (unexpected) are silently dropped.
  const sections = ACADEMY_SECTIONS.map((section) => {
    const articles: AcademyArticle[] = section.slugs
      .map((slug) => {
        const g = bySlug.get(slug);
        if (!g) return null;
        return {
          slug: g.slug,
          title: g.title,
          description: descriptionForSlug(g.slug)
        };
      })
      .filter((a): a is AcademyArticle => a !== null);
    return { title: section.title, articles };
  });

  return (
    <div className="-my-4 flex flex-col gap-6">
      <div>
        <Link
          href="/operations-academy"
          className="text-sm text-mint hover:underline"
        >
          &larr; Back to Operations Academy
        </Link>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          References
        </p>
        <h1 className="text-3xl font-semibold tracking-tight text-text-primary">
          Reference library
        </h1>
        <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
          Long-form deep dives on cannabis operations topics. Use these as
          primary research material, courses synthesize and quiz; references
          go wide and deep.
        </p>
      </div>
      {guides.length === 0 ? (
        <ContentNotIncluded what="The reference library" />
      ) : (
        <AcademySearchableList sections={sections} />
      )}
    </div>
  );
}
