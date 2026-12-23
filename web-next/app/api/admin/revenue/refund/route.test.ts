import { describe, it, expect, vi, beforeEach } from "vitest";

// Phase 3.3 (P4 fix-pass): /api/admin/revenue/refund route handler test.
//
// The route is wrapped by withAdminAudit which:
//   1. Calls requireAdmin() FIRST. notFound() throws on missing session OR
//      non-admin role; we don't differentiate 401 vs 403 — the public surface
//      is "this route does not exist" for everyone but admins (per the
//      D-06 + ROADMAP SC #1 invariant: admin-ness is never advertised).
//   2. Reads the request body, runs the handler, persists an admin_audit_log
//      row (one per non-GET call).
//
// The handler itself:
//   - Validates JSON body shape: charge_id + reason must be strings; missing
//     fields → 400.
//   - Imports refundPayment from @/lib/admin/client and forwards the call
//     to FastAPI. Throws → 502 with the upstream error string.
//
// No money math runs in the route — the FastAPI side computes refunds using
// the new payments pricing module from P1 (commit 1c641fe). The Next.js proxy
// just forwards what the admin typed.

// --- server-only bypass -------------------------------------------------------
vi.mock("server-only", () => ({}));

// --- requireAdmin mock --------------------------------------------------------
const mockRequireAdmin = vi.fn();
vi.mock("@/lib/admin/auth", () => ({ requireAdmin: mockRequireAdmin }));

// --- telemetry-server mock (audit failure path) -------------------------------
const mockTrackErrorServer = vi.fn(async () => undefined);
const mockEmitEventServer = vi.fn(async () => undefined);
vi.mock("@/lib/telemetry-server", () => ({
  trackErrorServer: (...args: unknown[]) => mockTrackErrorServer(...args),
  emitEventServer: (...args: unknown[]) => mockEmitEventServer(...args)
}));

// --- supabase mock used by withAdminAudit's audit_log insert ------------------
// Wave 9 (ECC supabase/M-3 fix-a): the audit insert path migrated from
// .from('admin_audit_log').insert(...) to .rpc('write_admin_audit', ...).
// `mockAuditInsert` is now wired to BOTH .insert() and .rpc() so the
// test bodies that assert on `mockAuditInsert.mockResolvedValue(...)`
// keep working.
const mockAuditInsert = vi.fn();
const mockSupabase = {
  from: vi.fn().mockImplementation(() => ({
    insert: (...args: unknown[]) => mockAuditInsert(...args)
  })),
  rpc: (..._args: unknown[]) => mockAuditInsert(..._args)
};
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => mockSupabase)
}));

// --- refundPayment mock (the upstream FastAPI call) ---------------------------
const mockRefundPayment = vi.fn();
vi.mock("@/lib/admin/client", () => ({
  refundPayment: (...args: unknown[]) => mockRefundPayment(...args)
}));

import { NextRequest } from "next/server";
const { POST } = await import("./route");

function makeReq(body: unknown, opts: { invalidJson?: boolean } = {}): NextRequest {
  const url = "http://localhost/api/admin/revenue/refund";
  const init: RequestInit = {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: opts.invalidJson ? "not-json" : JSON.stringify(body)
  };
  return new NextRequest(url, init);
}

function notFoundError(): Error {
  // Mirror the shape Next's notFound() throws — see set-seat-cap-action.test.ts.
  const err = new Error("NEXT_NOT_FOUND") as Error & { digest?: string };
  err.digest = "NEXT_NOT_FOUND";
  return err;
}

describe("POST /api/admin/revenue/refund", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({
      id: "admin-1",
      email: "admin@landraceops.com",
      user_role: "admin"
    });
    mockAuditInsert.mockResolvedValue({ error: null });
    mockRefundPayment.mockResolvedValue({
      refund_id: "ref-1",
      status: "succeeded",
      amount_cents: 1000,
      local_payment_updated: true
    });
  });

  it("propagates notFound when the caller has no session (requireAdmin throws)", async () => {
    mockRequireAdmin.mockImplementationOnce(() => {
      throw notFoundError();
    });
    await expect(
      POST(makeReq({ charge_id: "ch_1", reason: "duplicate" }), {} as never)
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockRefundPayment).not.toHaveBeenCalled();
    expect(mockAuditInsert).not.toHaveBeenCalled();
  });

  it("propagates notFound when the caller is authenticated but non-admin", async () => {
    // requireAdmin() applies the SAME notFound() to both unauthenticated AND
    // non-admin (per D-06 / ROADMAP SC #1: admin status is never advertised).
    mockRequireAdmin.mockImplementationOnce(() => {
      throw notFoundError();
    });
    await expect(
      POST(makeReq({ charge_id: "ch_1", reason: "duplicate" }), {} as never)
    ).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockRefundPayment).not.toHaveBeenCalled();
  });

  it("returns 200 + result, calls refundPayment, writes admin_audit_log row on happy path", async () => {
    const res = await POST(
      makeReq({
        charge_id: "ch_abc123",
        reason: "duplicate",
        amount_cents: 1500
      }),
      {} as never
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).toMatchObject({
      refund_id: "ref-1",
      status: "succeeded",
      amount_cents: 1000,
      local_payment_updated: true
    });
    expect(mockRefundPayment).toHaveBeenCalledTimes(1);
    expect(mockRefundPayment).toHaveBeenCalledWith({
      charge_id: "ch_abc123",
      reason: "duplicate",
      amount_cents: 1500
    });
    // withAdminAudit MUST have written exactly one audit row capturing the
    // admin actor, the route, the request body, and the response status.
    // Wave 9: invoked via supabase.rpc('write_admin_audit', {...}) instead
    // of .from('admin_audit_log').insert(...). actor_user_id is now bound
    // server-side (auth.uid()) so we don't assert on it from the client.
    expect(mockAuditInsert).toHaveBeenCalledTimes(1);
    const rpcCall = mockAuditInsert.mock.calls[0];
    expect(rpcCall[0]).toBe("write_admin_audit");
    const params = rpcCall[1];
    expect(params).toMatchObject({
      p_route: "/api/admin/revenue/refund",
      p_verb: "POST",
      p_response_status: 200
    });
    expect(params.p_request_body).toMatchObject({
      charge_id: "ch_abc123",
      reason: "duplicate",
      amount_cents: 1500
    });
  });

  it("returns 400 when charge_id is missing from the body", async () => {
    const res = await POST(makeReq({ reason: "duplicate" }), {} as never);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json).toMatchObject({ error: "missing_required_fields" });
    expect(mockRefundPayment).not.toHaveBeenCalled();
  });

  it("returns 400 when reason is missing from the body", async () => {
    const res = await POST(makeReq({ charge_id: "ch_1" }), {} as never);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json).toMatchObject({ error: "missing_required_fields" });
    expect(mockRefundPayment).not.toHaveBeenCalled();
  });

  it("returns 400 when the body is not valid JSON", async () => {
    const res = await POST(makeReq(null, { invalidJson: true }), {} as never);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json).toMatchObject({ error: "invalid_json" });
    expect(mockRefundPayment).not.toHaveBeenCalled();
  });

  it("returns 502 when refundPayment throws (upstream FastAPI error, eg already-refunded 409)", async () => {
    // Idempotency / already-refunded is enforced by FastAPI; the proxy sees
    // it as a non-OK response which refundPayment converts to a thrown
    // Error. The proxy MUST forward that as 502 so the admin sees the
    // upstream message but the audit row still records the failure.
    mockRefundPayment.mockRejectedValueOnce(
      new Error("refundPayment: 409 already_refunded")
    );
    const res = await POST(
      makeReq({ charge_id: "ch_dup", reason: "duplicate" }),
      {} as never
    );
    expect(res.status).toBe(502);
    const json = await res.json();
    expect(json.error).toContain("already_refunded");
    // Even on the failure path, withAdminAudit MUST persist the audit row
    // — the after_snapshot captures the 502 + error message.
    expect(mockAuditInsert).toHaveBeenCalledTimes(1);
    const params = mockAuditInsert.mock.calls[0][1];
    expect(params.p_response_status).toBe(502);
  });

  it("audit row insert failure does NOT swallow the legitimate response (degrades silently to logs)", async () => {
    // withAdminAudit's contract: if the audit insert returns {error}, the
    // legitimate 200 response is preserved. Observable in console.error +
    // trackErrorServer. Mirrors web-next/lib/admin/audit.test.ts.
    mockAuditInsert.mockResolvedValueOnce({
      error: { code: "42501", message: "RLS denied" }
    });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(
      makeReq({ charge_id: "ch_1", reason: "duplicate" }),
      {} as never
    );
    expect(res.status).toBe(200);
    expect(consoleSpy).toHaveBeenCalled();
    expect(mockTrackErrorServer).toHaveBeenCalledTimes(1);
    expect(mockTrackErrorServer.mock.calls[0][0]).toMatchObject({
      message: "admin_audit_write_failed",
      surface: "web-next"
    });
    consoleSpy.mockRestore();
  });
});
