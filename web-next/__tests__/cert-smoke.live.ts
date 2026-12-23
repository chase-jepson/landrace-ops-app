/**
 * Manual live-fire smoke test for the cert flow.
 *
 * NOT part of the default vitest run - this file uses the `.live.ts`
 * suffix so vitest's `*.test.{ts,tsx}` include pattern doesn't pick it
 * up. Run it explicitly via `npm run test:live:cert` when you want to
 * verify the cert + PNG render against a real running stack (typically
 * before a release that touches /cert/* or the PNG generator).
 *
 * Asserts:
 *  - GET /cert/<id>            -> 200 + body contains "Certificate of Completion"
 *  - GET /api/cert/<id>/png    -> 200 + content-type image/png + Cache-Control: public, max-age=31536000
 *  - GET /cert/<unknown>       -> 404
 *  - GET /api/cert/<unknown>   -> 404
 *
 * Requires:
 *  - dev server on http://localhost:3000 (cd web-next && npm run dev)
 *  - SUPABASE_SERVICE_ROLE_KEY + NEXT_PUBLIC_SUPABASE_URL in env (source .env.local.sh)
 *  - CERT_SMOKE_TEST_USER_ID set to a real auth.users.id (test seed)
 *
 * Fails loudly when env is missing - this is opt-in tooling, so a
 * missing env var means "you ran the command wrong," not "skip me."
 * The everyday `npm test` run never loads this file at all.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient } from "@supabase/supabase-js";

const BASE = process.env.CERT_SMOKE_BASE_URL ?? "http://localhost:3000";
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TEST_USER_ID = process.env.CERT_SMOKE_TEST_USER_ID;

if (!SUPABASE_URL || !SERVICE_KEY || !TEST_USER_ID) {
  throw new Error(
    "cert-smoke.live.ts requires NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL), " +
      "SUPABASE_SERVICE_ROLE_KEY, and CERT_SMOKE_TEST_USER_ID. Source " +
      ".env.local.sh and export CERT_SMOKE_TEST_USER_ID=<auth.users.id>.",
  );
}

describe("cert smoke", () => {
  let certId = "";
  let testCourseId = "";

  beforeAll(async () => {
    const sb = createClient(SUPABASE_URL!, SERVICE_KEY!);

    // core-cannabis is a guaranteed-existing course slug from Phase 30 seed.
    const { data: course, error: courseErr } = await sb
      .from("courses")
      .select("id")
      .eq("slug", "core-cannabis")
      .maybeSingle();
    if (courseErr) throw new Error(`course lookup failed: ${courseErr.message}`);
    if (!course) throw new Error("core-cannabis course missing; cannot run cert smoke");
    testCourseId = course.id as string;

    const { data: row, error } = await sb
      .from("user_path_completion")
      .upsert(
        {
          user_id: TEST_USER_ID!,
          course_id: testCourseId,
          completed_at: new Date().toISOString(),
        },
        { onConflict: "user_id,course_id" },
      )
      .select("id")
      .single();
    if (error || !row) {
      throw new Error(`failed to seed cert: ${error?.message ?? "no row"}`);
    }
    certId = row.id as string;
  });

  afterAll(async () => {
    if (!certId || !testCourseId) return;
    const sb = createClient(SUPABASE_URL!, SERVICE_KEY!);
    await sb
      .from("user_path_completion")
      .delete()
      .eq("user_id", TEST_USER_ID!)
      .eq("course_id", testCourseId);
  });

  it("HTML cert page returns 200 with the right body", async () => {
    const r = await fetch(`${BASE}/cert/${certId}`);
    expect(r.status).toBe(200);
    const text = await r.text();
    expect(text).toContain("Certificate of Completion");
  });

  it("PNG endpoint returns image/png with the immutable cache header", async () => {
    const r = await fetch(`${BASE}/api/cert/${certId}/png`);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type") ?? "").toMatch(/^image\/png/);
    const cache = r.headers.get("cache-control") ?? "";
    expect(cache).toMatch(/public,\s*max-age=31536000/);
  });

  it("invalid cert id returns 404 on HTML route", async () => {
    const r = await fetch(`${BASE}/cert/00000000-0000-0000-0000-000000000000`);
    expect(r.status).toBe(404);
  });

  it("invalid cert id returns 404 on PNG route", async () => {
    const r = await fetch(
      `${BASE}/api/cert/00000000-0000-0000-0000-000000000000/png`,
    );
    expect(r.status).toBe(404);
  });
});
