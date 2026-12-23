import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { createServerClient } from "@/lib/supabase-server";
import { CertVisual } from "@/components/cert/CertVisual";

interface CertPageProps {
  params: Promise<{ id: string }>;
}

interface CertRow {
  id: string;
  completed_at: string;
  display_name: string | null;
  course_title: string;
  course_slug: string;
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function CertPage({
  params,
}: CertPageProps): Promise<ReactElement> {
  const { id } = await params;

  // Resolve one certificate by its ID through `get_certificate_by_id()`.
  const supabase = await createServerClient();
  const { data: rows } = await supabase
    .rpc("get_certificate_by_id", { p_id: id });
  const row = Array.isArray(rows) ? (rows[0] as CertRow | undefined) : null;
  if (!row) notFound();

  const cert = row;
  const studentName = cert.display_name ?? "Operations Academy Graduate";

  return (
    <main className="-my-4 flex flex-col gap-8 pb-16">
      <CertVisual
        studentName={studentName}
        courseTitle={cert.course_title}
        completedAt={cert.completed_at}
        certId={cert.id}
      />
      <div className="flex justify-center gap-3">
        <a
          href={`/api/cert/${cert.id}/png`}
          download={`landrace-ops-cert-${cert.id}.png`}
          className="inline-flex items-center justify-center rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-medium text-bg-base hover:bg-mint/90"
        >
          Download PNG
        </a>
        <Link
          href={`/operations-academy/${cert.course_slug}`}
          className="inline-flex items-center justify-center rounded-[var(--radius-pill)] border border-border px-5 py-2.5 text-sm font-medium text-text-primary hover:border-mint/50"
        >
          See course
        </Link>
      </div>
    </main>
  );
}
