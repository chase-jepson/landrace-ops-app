"use client";

import { useState, type ReactElement } from "react";
import { generateReportPdf } from "@/lib/compare/api";

export interface PrintButtonProps {
  runId: string;
  dispensaryName?: string;
  generatedAt?: string;
  /**
   * If the eager-render task has already produced the PDF for this
   * run, the report payload carries a download URL. When set we
   * render a plain <a download> so the file streams to disk on click
   * with zero latency. When null we fall back to the synchronous
   * /pdf endpoint, which spins up Playwright (5-15s).
   */
  pdfUrl?: string | null;
}

function buildFilename(dispensaryName?: string, generatedAt?: string): string {
  const slug = dispensaryName
    ? dispensaryName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "") || "report"
    : "report";
  const date = generatedAt ? new Date(generatedAt) : new Date();
  const datePart = Number.isFinite(date.getTime())
    ? date.toISOString().slice(0, 10)
    : new Date().toISOString().slice(0, 10);
  return `market-scan-${slug}-${datePart}.pdf`;
}

/**
 * Download Report button.
 *
 * Two modes:
 * - Eager (preferred): pdfUrl is set on the run because the post-
 *   completion render task already uploaded the file to R2. We render
 *   a real <a download> so click triggers an instant disk stream.
 * - Sync fallback: pdfUrl is null (run predates the eager task, or
 *   the worker hasn't finished yet). Click POSTs the /pdf endpoint,
 *   which renders synchronously, persists the URL, and returns it.
 *
 * If the synchronous render errors, we surface a brief inline message
 * and keep the button enabled so the user can retry. We deliberately
 * do NOT fall back to window.print() — that opens the browser's print
 * modal, which looks like a bug rather than a degradation.
 */
export function PrintButton({
  runId,
  dispensaryName,
  generatedAt,
  pdfUrl,
}: PrintButtonProps): ReactElement {
  const filename = buildFilename(dispensaryName, generatedAt);

  if (pdfUrl) {
    return (
      <a
        href={pdfUrl}
        download={filename}
        rel="noopener"
        className="inline-flex items-center rounded-[var(--radius-input)] border border-mint-glow bg-mint-soft px-4 py-2 text-sm font-semibold text-mint transition hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        data-testid="print-report-button"
      >
        Download Report
      </a>
    );
  }

  return <SyncFallbackButton runId={runId} />;
}

function SyncFallbackButton({ runId }: { runId: string }): ReactElement {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleClick = async (): Promise<void> => {
    setError(null);
    setPending(true);
    try {
      const result = await generateReportPdf(runId);
      const link = document.createElement("a");
      link.href = result.download_url;
      link.download = result.filename;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setError("Couldn't generate the PDF. Try again in a moment.");
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={handleClick}
        disabled={pending}
        className="rounded-[var(--radius-input)] border border-mint-glow bg-mint-soft px-4 py-2 text-sm font-semibold text-mint transition hover:shadow-[var(--shadow-button)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:cursor-not-allowed disabled:opacity-60"
        data-testid="print-report-button"
      >
        {pending ? "Preparing PDF..." : "Download Report"}
      </button>
      {error ? (
        <span className="text-xs text-warning">{error}</span>
      ) : null}
    </div>
  );
}
