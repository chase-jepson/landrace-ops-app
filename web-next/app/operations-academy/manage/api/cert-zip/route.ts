/**
 * GET /operations-academy/manage/api/cert-zip
 *
 * Cert export route — Wave 5 stub.
 *
 * TODO(Wave 6): Replace this stub with real PDF generation + JSZip archive.
 *   - Install `jszip` and `@react-pdf/renderer`.
 *   - Call `renderCertPdf()` (lib/operations-academy/org/cert-pdf/render.ts) per completion.
 *   - Pack PDFs into a ZIP with JSZip.
 *   - Return as Content-Type: application/zip.
 *
 * Auth: requireOrgAdmin() — only org admins may export certs.
 * Scope: ?user_id=X  → certs for one member (must be in caller's org)
 *        ?org_id=Y   → certs for entire org (Y must match caller's org)
 *        (no params) → same as org_id=<caller's org>
 */
import { NextResponse, type NextRequest } from "next/server";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";

export async function GET(_req: NextRequest): Promise<NextResponse> {
  // Auth check — throws notFound() for non-admins (matches requireOrgAdmin contract).
  await requireOrgAdmin();

  // Wave 6 fills in real PDF + ZIP generation here.
  return NextResponse.json(
    { error: "PDF generation pending Wave 6" },
    { status: 501 }
  );
}
