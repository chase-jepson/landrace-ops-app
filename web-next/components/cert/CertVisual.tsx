import type { ReactElement } from "react";

export interface CertVisualProps {
  studentName: string;
  courseTitle: string;
  completedAt: string; // ISO date
  certId: string;
}

export function CertVisual({
  studentName,
  courseTitle,
  completedAt,
  certId,
}: CertVisualProps): ReactElement {
  const issuedDate = new Date(completedAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  return (
    <article className="relative mx-auto flex max-w-4xl flex-col items-center gap-6 rounded-[var(--radius-card)] border border-mint/30 bg-bg-base px-12 py-16 text-center">
      <p className="text-[11px] font-medium uppercase tracking-[0.24em] text-mint">
        Landrace Ops
      </p>
      <p className="text-xs uppercase tracking-[0.18em] text-text-secondary">
        Certificate of Completion
      </p>
      <h1 className="text-4xl font-semibold tracking-tight text-text-primary md:text-5xl">
        {studentName}
      </h1>
      <p className="max-w-2xl text-lg text-text-secondary">completed</p>
      <h2 className="text-2xl font-semibold tracking-tight text-mint md:text-3xl">
        {courseTitle}
      </h2>
      <p className="text-sm text-text-secondary">Issued {issuedDate}</p>
      <p className="text-[11px] text-text-muted">
        Verify at landraceops.com/cert/{certId}
      </p>
    </article>
  );
}
