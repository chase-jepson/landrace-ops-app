import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { fetchReportByTokenServer } from "@/lib/compare/report-api";
import { PaidReportView } from "../PaidReportView";
import { PdfReadyMarker } from "./PdfReadyMarker";

interface PrintPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ token?: string }>;
}

/**
 * Print-only render route used by the server-side PDF generator (issue
 * #131). Loaded by Playwright with a signed render token, no Supabase
 * session, no chrome (sidebar / header). The PaidReportView already has
 * print-mode CSS via `@media print` and `print:` Tailwind variants, so
 * the same component renders cleanly here when Chromium is told to use
 * the print media type via `page.pdf()`.
 *
 * Public-by-token: the API verifies the HMAC signature + run-id binding +
 * 5-minute expiry before returning the payload. Without a valid token
 * this page 404s.
 */
export default async function PrintReportPage({
  params,
  searchParams,
}: PrintPageProps): Promise<ReactElement> {
  const { id } = await params;
  const { token } = await searchParams;

  if (!token) {
    notFound();
  }

  const result = await fetchReportByTokenServer(id, token);
  if (!result.ok) {
    notFound();
  }

  return (
    <div className="bg-bg-base">
      <PaidReportView report={result.payload} activeTab="summary" />
      <PdfReadyMarker />
    </div>
  );
}
