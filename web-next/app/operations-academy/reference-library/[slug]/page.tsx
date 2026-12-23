import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getReferenceGuide, listReferenceGuides } from "@/lib/api";
import { MarkdownView } from "@/components/MarkdownView";
import { requireAdmin } from "@/lib/admin/auth";
import { createServerClient } from "@/lib/supabase-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface GuidePageProps {
  params: Promise<{ slug: string }>;
}

async function getAccessTokenOrNotFound(): Promise<string> {
  await requireAdmin();
  const supabase = await createServerClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) notFound();
  return token;
}

export async function generateMetadata({ params }: GuidePageProps): Promise<Metadata> {
  const { slug } = await params;
  const token = await getAccessTokenOrNotFound();
  const guide = await getReferenceGuide(slug, token);
  return { title: guide.title };
}

export default async function GuidePage({ params }: GuidePageProps): Promise<ReactElement> {
  const { slug } = await params;
  const token = await getAccessTokenOrNotFound();
  const [guide, { data: allGuides }] = await Promise.all([
    getReferenceGuide(slug, token),
    listReferenceGuides(token)
  ]);

  // Map of slug -> title so MarkdownView can rewrite inline `.md` refs to
  // the target guide's title (Plan 29-14 v3).
  const guideTitlesBySlug = Object.fromEntries(
    allGuides.map((g) => [g.slug, g.title])
  );

  return (
    <article className="-my-4 flex flex-col gap-6">
      <div>
        <Link
          href="/operations-academy/reference-library"
          className="text-sm text-mint hover:underline"
        >
          &larr; Back to references
        </Link>
      </div>
      <h1 className="text-3xl font-semibold text-text-primary">{guide.title}</h1>
      <MarkdownView
        markdown={guide.markdown}
        guideTitlesBySlug={guideTitlesBySlug}
        stripLeadingH1
      />
    </article>
  );
}
