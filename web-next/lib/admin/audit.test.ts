import { describe, it, expect, vi, beforeEach } from "vitest";

// prove that when admin_audit_log.insert returns
// {error: ...}, both withAdminAudit and writeAdminAudit:
//   1. console.error the failure (so it's visible in Worker tail logs)
//   2. emit a trackErrorServer "admin_audit_write_failed" event
// without throwing — the legitimate admin action MUST still return its
// response.

vi.mock("server-only", () => ({}));

const mockTrackErrorServer = vi.fn(async () => undefined);
const mockEmitEventServer = vi.fn(async () => undefined);
vi.mock("@/lib/telemetry-server", () => ({
  trackErrorServer: (...args: unknown[]) => mockTrackErrorServer(...args),
  emitEventServer: (...args: unknown[]) => mockEmitEventServer(...args)
}));

const mockRequireAdmin = vi.fn();
vi.mock("@/lib/admin/auth", () => ({ requireAdmin: mockRequireAdmin }));

// Wave 9 (ECC supabase/M-3 fix-a): the audit insert path migrated from
// .from('admin_audit_log').insert(...) to .rpc('write_admin_audit', ...).
// `mockInsert` retains its name to keep the test bodies untouched but
// is now wired to the rpc() mock surface.
const mockInsert = vi.fn();
const mockSupabase = {
  from: vi.fn().mockImplementation((_table: string) => ({
    insert: (...args: unknown[]) => mockInsert(...args)
  })),
  rpc: (..._args: unknown[]) => mockInsert(..._args)
};
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => mockSupabase)
}));

const { withAdminAudit, writeAdminAudit } = await import("./audit");

describe("withAdminAudit (Route Handler wrapper)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequireAdmin.mockResolvedValue({ id: "admin-1" });
  });

  it("logs to console.error and emits trackErrorServer when insert returns {error}", async () => {
    mockInsert.mockResolvedValue({
      error: { code: "42501", message: "RLS denied admin_audit_log insert" }
    });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const handler = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const wrapped = withAdminAudit(handler);

    const req = new Request("https://example.com/api/admin/test", {
      method: "POST",
      body: JSON.stringify({ id: "thing-1" }),
      headers: { "content-type": "application/json" }
    }) as unknown as Parameters<typeof wrapped>[0];

    const response = await wrapped(req, {} as never);

    // The legitimate handler response is preserved.
    expect(response.status).toBe(200);
    // The audit failure is observable in BOTH channels.
    expect(consoleSpy).toHaveBeenCalled();
    const consoleArgs = consoleSpy.mock.calls[0];
    expect(consoleArgs[0]).toContain("admin_audit");
    expect(mockTrackErrorServer).toHaveBeenCalledTimes(1);
    expect(mockTrackErrorServer.mock.calls[0][0]).toMatchObject({
      message: "admin_audit_write_failed",
      level: "error",
      surface: "web-next"
    });

    consoleSpy.mockRestore();
  });

  it("does NOT log or emit when insert returns {error: null}", async () => {
    mockInsert.mockResolvedValue({ error: null });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const handler = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );
    const wrapped = withAdminAudit(handler);

    const req = new Request("https://example.com/api/admin/test", {
      method: "POST",
      body: JSON.stringify({ id: "thing-1" }),
      headers: { "content-type": "application/json" }
    }) as unknown as Parameters<typeof wrapped>[0];

    await wrapped(req, {} as never);

    expect(consoleSpy).not.toHaveBeenCalled();
    expect(mockTrackErrorServer).not.toHaveBeenCalled();

    consoleSpy.mockRestore();
  });
});

describe("writeAdminAudit (server-action helper)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("logs to console.error and emits trackErrorServer on insert {error}", async () => {
    mockInsert.mockResolvedValue({
      error: { code: "42501", message: "RLS" }
    });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    await writeAdminAudit({
      actor_user_id: "admin-1",
      action: "feature_flag.toggle",
      target_id: "flag-1",
      before: null,
      after: { value: true }
    });

    expect(consoleSpy).toHaveBeenCalled();
    expect(mockTrackErrorServer).toHaveBeenCalledTimes(1);
    expect(mockTrackErrorServer.mock.calls[0][0]).toMatchObject({
      message: "admin_audit_write_failed",
      surface: "web-next"
    });

    consoleSpy.mockRestore();
  });
});
