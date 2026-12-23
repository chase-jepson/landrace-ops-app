// Phase 33-17 Task 3a — /api/admin/revenue/refund Next.js proxy.
//
// POSTs the body through to FastAPI's /api/admin/revenue/refund. The
// withAdminAudit HOF (D-06) writes one audit row on the Next.js side; the
// FastAPI handler ALSO writes one as belt-and-suspenders. Two rows is the
// intended safety pattern (T-32-17-05).
//
// withAdminAudit gates via requireAdmin() before the handler runs, so any
// non-admin gets 404 here long before the FastAPI request fires.
import "server-only";

import { NextResponse, type NextRequest } from "next/server";
import { withAdminAudit } from "@/lib/admin/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handler(req: NextRequest): Promise<Response> {
  const { refundPayment } = await import("@/lib/admin/client");
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "invalid_json" },
      { status: 400 }
    );
  }

  // Light validation — the FastAPI Pydantic model is the structural gate.
  // The Next.js side only enforces that the required fields are strings.
  if (
    typeof body !== "object" ||
    body === null ||
    typeof (body as { charge_id?: unknown }).charge_id !== "string" ||
    typeof (body as { reason?: unknown }).reason !== "string"
  ) {
    return NextResponse.json(
      { error: "missing_required_fields" },
      { status: 400 }
    );
  }

  try {
    const result = await refundPayment(
      body as { charge_id: string; amount_cents?: number; reason: string }
    );
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: message }, { status: 502 });
  }
}

export const POST = withAdminAudit(handler);
