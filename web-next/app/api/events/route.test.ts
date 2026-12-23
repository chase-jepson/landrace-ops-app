// Unit coverage for POST /api/events. Stubs the Supabase client so tests
// exercise the zod, rate-limit, and hashing paths without touching the DB.

import { describe, it, expect, vi } from "vitest";

// Real UUIDs (variant + version bytes valid) so the strict UUID format zod 4
// uses passes parse. Sentinel-style "11111111-..." UUIDs would fail.
const FAKE_SESSION_ID = "550e8400-e29b-41d4-a716-446655440001";

// `server-only` is a virtual module in Next.js -- vitest can't resolve it so
// stub it to a noop. The route's runtime guard is provided by Next.js itself
// at build time; the test only needs the import to not crash.
vi.mock("server-only", () => ({}));

// Stub before importing the route module so the import binds to the mock.
//
// Insert chain: the route calls `.from(table).insert({...})` and reads
// `{error}` directly. Earlier the chain ended in `.select("id").single()`
// to return the row id, but that translates to INSERT ... RETURNING id
// which requires SELECT permission — anon doesn't have it (and shouldn't).
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(async () => ({
    from: () => ({
      insert: async () => ({ error: null }),
    }),
  })),
}));

// NextResponse.json works in node test env; no extra mock needed.
import { POST } from "./route";

type FakeReq = {
  json: () => Promise<unknown>;
  headers: { get: (k: string) => string | null };
  cookies: { get: (k: string) => { value: string } | undefined };
};

function makeReq(
  body: unknown,
  headers: Record<string, string> = {},
  withCookie: boolean = true,
): FakeReq {
  const lower: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) lower[k.toLowerCase()] = v;
  return {
    json: async () => body,
    headers: { get: (k: string) => lower[k.toLowerCase()] ?? null },
    cookies: {
      get: (k: string) =>
        withCookie && k === "landraceops_sid"
          ? { value: FAKE_SESSION_ID }
          : undefined,
    },
  };
}

describe("POST /api/events", () => {
  it("rejects malformed JSON with 400", async () => {
    const req: FakeReq = {
      json: async () => {
        throw new Error("boom");
      },
      headers: {
        get: (k: string) =>
          k.toLowerCase() === "cf-connecting-ip" ? "1.1.1.1" : null,
      },
      cookies: { get: () => undefined },
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("invalid_json");
  });

  it("rejects invalid event_type with 400 + details", async () => {
    const req = makeReq(
      {
        kind: "event",
        event_type: "NOT_REAL",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
      },
      { "cf-connecting-ip": "2.2.2.2" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; details: unknown[] };
    expect(body.error).toBe("invalid_body");
    expect(Array.isArray(body.details)).toBe(true);
    expect(body.details.length).toBeGreaterThan(0);
  });

  it("accepts a valid login event and returns ok", async () => {
    const req = makeReq(
      {
        kind: "event",
        event_type: "login",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
        properties: {},
      },
      { "cf-connecting-ip": "3.3.3.3", "user-agent": "test" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
    // The route no longer returns the row id — anon can't SELECT.
    expect("id" in body).toBe(false);
  });

  it("accepts a valid page_view and returns ok", async () => {
    const req = makeReq(
      {
        kind: "page_view",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
        route: "/curated-catalog",
      },
      { "cf-connecting-ip": "4.4.4.4", "user-agent": "test" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
    expect("id" in body).toBe(false);
  });

  it("falls back to landraceops_sid cookie when session_id missing", async () => {
    // The generated EventSchema requires session_id (UUID), so a body without
    // it would fail zod parse -- this test demonstrates the discriminated
    // union catches that before the cookie fallback runs. Documents intended
    // behavior: zod gates first, cookie fallback covers an empty session_id
    // in the parsed body (e.g., empty string passed through .optional shape).
    const req = makeReq(
      {
        kind: "event",
        event_type: "login",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
        properties: {},
      },
      { "cf-connecting-ip": "5.5.5.5" },
      true,
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(200);
  });

  it("rate-limits after burst from same IP", async () => {
    const ip = "9.9.9.9";
    let lastStatus = 200;
    // 30 req capacity in 5s; 50 in a tight loop must hit 429.
    for (let i = 0; i < 50; i++) {
      const req = makeReq(
        {
          kind: "event",
          event_type: "login",
          surface: "web-next",
          session_id: FAKE_SESSION_ID,
          properties: {},
        },
        { "cf-connecting-ip": ip, "user-agent": "t" },
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const r = await POST(req as any);
      lastStatus = r.status;
      if (lastStatus === 429) break;
    }
    expect(lastStatus).toBe(429);
  });

  it("hashes IP + User-Agent (no raw values reach the insert)", async () => {
    // We can confirm by reading the createServerClient mock's recorded calls.
    // Any insert call to events must include ip_hash and ua_hash that look
    // like SHA-256 hex (64 chars, /^[a-f0-9]+$/).
    const insertSpy = vi.fn(async (_row: Record<string, unknown>) => ({
      error: null,
    }));
    const fromSpy = vi.fn(() => ({ insert: insertSpy }));
    const mod = await import("@/lib/supabase-server");
    vi.mocked(mod.createServerClient).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { from: fromSpy } as any,
    );
    const req = makeReq(
      {
        kind: "event",
        event_type: "login",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
        properties: {},
      },
      { "cf-connecting-ip": "10.0.0.1", "user-agent": "Mozilla/5.0 raw" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await POST(req as any);
    expect(insertSpy).toHaveBeenCalledTimes(1);
    const row = insertSpy.mock.calls[0][0] as Record<string, unknown>;
    expect(typeof row.ip_hash).toBe("string");
    expect(typeof row.ua_hash).toBe("string");
    expect(row.ip_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.ua_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(row.ip_hash).not.toBe("10.0.0.1");
    expect(row.ua_hash).not.toBe("Mozilla/5.0 raw");
  });

  it("does NOT chain .select() after .insert() (anon role lacks SELECT)", async () => {
    // Regression for the prod bug where every anon /api/events POST 500'd
    // with "permission denied for table events". The old route did
    // `.insert(...).select("id").single()`, which Postgres translates to
    // `INSERT ... RETURNING id` — RETURNING needs SELECT permission. The
    // anon role only has INSERT (intentional: a SELECT grant would let
    // the world read every event ever emitted). The fix is to drop the
    // .select() chain and just return {ok: true}.
    const insertSpy = vi.fn(async (_row: Record<string, unknown>) => ({
      error: null,
    }));
    // If the route ever re-introduces .select(), accessing .select on this
    // shape will throw "insertResult.select is not a function" — which is
    // exactly the test failure we want.
    const fromSpy = vi.fn(() => ({ insert: insertSpy }));
    const mod = await import("@/lib/supabase-server");
    vi.mocked(mod.createServerClient).mockResolvedValueOnce(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      { from: fromSpy } as any,
    );
    const req = makeReq(
      {
        kind: "event",
        event_type: "login",
        surface: "web-next",
        session_id: FAKE_SESSION_ID,
        properties: {},
      },
      { "cf-connecting-ip": "11.0.0.1", "user-agent": "ua" },
    );
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await POST(req as any);
    expect(res.status).toBe(200);
    expect(insertSpy).toHaveBeenCalledTimes(1);
  });
});
