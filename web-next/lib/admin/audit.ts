// Phase 33-06 — server-only admin audit middleware (D-06).
//
// `withAdminAudit(handler)` wraps any /api/admin/* Route Handler so:
//   1. `requireAdmin()` runs FIRST — non-admins get 404 before the handler executes.
//   2. The handler runs, returning a Response.
//   3. For every NON-GET method we insert one row into public.admin_audit_log
//      capturing actor, route, verb, request body, response body + status,
//      and duration. GET requests are intentionally NOT audited (D-06: reads
//      out of scope to keep audit-log signal high).
//
// Trust model:
//   - Insert uses the JWT-authenticated Supabase server client (anon key +
//     cookie session). RLS is the second-layer check. service_role is reserved
//     for Edge Functions per D-11 and is NEVER used here.
//   - request_body and after_snapshot are jsonb. Future hardening plan will
//     redact known sensitive keys (password, token, secret) — accepted MVP risk.
//
// `import "server-only"` is REQUIRED. CI guard `assert_admin_isolation.ts`
// fails the build if anything in `lib/admin/**` is reachable from a public
// client chunk (SC #14).
import "server-only";

import type { NextRequest } from "next/server";
import { createServerClient } from "@/lib/supabase-server";
import { emitEventServer, trackErrorServer } from "@/lib/telemetry-server";
import { requireAdmin } from "./auth";

export type AdminHandler<T> = (req: NextRequest, ctx: T) => Promise<Response>;

export function withAdminAudit<T>(handler: AdminHandler<T>): AdminHandler<T> {
  return async (req, ctx) => {
    // Step 1: gate. requireAdmin() throws notFound() (404) on missing session
    // or non-admin role; the throw propagates and Next renders 404 — handler
    // never runs.
    const admin = await requireAdmin();

    const verb = req.method;
    const url = new URL(req.url);
    const route = url.pathname;

    // Capture request body BEFORE the handler consumes it. Cloning is required
    // because the handler will read the same stream. Best-effort JSON parse;
    // non-JSON bodies (CSV upload etc.) record null and rely on the route
    // signature for forensic intent.
    let reqBody: unknown = null;
    if (verb !== "GET") {
      reqBody = await req
        .clone()
        .json()
        .catch(() => null);
    }

    const startedAt = Date.now();
    let response: Response;
    let responseBody: unknown = null;
    try {
      response = await handler(req, ctx);
      // Capture JSON response bodies for non-GET requests so the audit row
      // contains the after-snapshot. Cloning so the caller still gets a
      // readable response stream.
      const ct = response.headers.get("content-type") ?? "";
      if (verb !== "GET" && ct.includes("application/json")) {
        responseBody = await response
          .clone()
          .json()
          .catch(() => null);
      }
    } catch (err) {
      // Handler threw (likely notFound() rethrow or internal failure).
      // Synthesise a 500 response and record the message in the audit row;
      // re-throw is NOT used — admin observability is more valuable than
      // letting an unhandled error escape past the audit insert.
      const message = err instanceof Error ? err.message : String(err);
      response = new Response(JSON.stringify({ error: message }), {
        status: 500,
        headers: { "content-type": "application/json" }
      });
      responseBody = { error: message };
    }

    const durationMs = Date.now() - startedAt;

    // Reads are NOT audited (D-06).
    if (verb !== "GET") {
      const supabase = await createServerClient();
      const targetId =
        (typeof reqBody === "object" && reqBody !== null && "id" in reqBody
          ? (reqBody as { id?: unknown }).id
          : undefined) ??
        url.searchParams.get("id") ??
        null;

      // ECC supabase/M-3 fix-a: route through the SECURITY DEFINER RPC
      // instead of direct INSERT. The RPC stamps actor_user_id from
      // auth.uid() and occurred_at from now(), preventing a compromised
      // admin from forging or backdating rows. The TS-side admin.id is
      // still passed only for the failure-log message context; the trusted
      // actor binding lives inside write_admin_audit().
      const { error: auditErr } = await supabase.rpc("write_admin_audit", {
        p_route: route,
        p_verb: verb,
        p_request_body: (reqBody ?? null) as never,
        p_target_id: typeof targetId === "string" ? targetId : null,
        p_before_snapshot: null,
        p_after_snapshot: (responseBody ?? null) as never,
        p_response_status: response.status,
        p_duration_ms: durationMs
      });
      if (auditErr) {
        console.error("[admin_audit] insert failed:", {
          route,
          verb,
          actor: admin.id,
          code: auditErr.code,
          msg: auditErr.message
        });
        await trackErrorServer({
          level: "error",
          surface: "web-next",
          message: "admin_audit_write_failed",
          route,
          user_id: admin.id,
          properties: { verb, code: auditErr.code }
        });
        await emitEventServer({
          event_type: "admin_audit_write_failed",
          user_id: admin.id,
          properties: {
            route,
            verb,
            error_message: auditErr.message
          }
        });
      }
    }

    return response;
  };
}

// ---------------------------------------------------------------------------
// writeAdminAudit — server-action audit helper.
//
// `withAdminAudit` above is a Route Handler wrapper (handlers shaped as
// (req, ctx) => Promise<Response>). Server Actions don't fit that shape, so
// this helper exists as the supported alternative for action-based admin
// mutations (toggleFlag, etc.).
//
// Writes one row to public.admin_audit_log with action / target / before /
// after fields populated. Failure to insert MUST NOT propagate — admin
// observability degrades to silent if the insert fails (e.g. RLS misconfig),
// but the legitimate action keeps working. We log to console.error so the
// degradation is observable in server logs.
//
// `actor_user_id` MUST be supplied by the caller after a successful
// requireAdmin / re-check; passing the wrong id silently corrupts the audit
// trail. The 30.1 toggleFlag preserves its 3-layer admin gate (Zod allowlist,
// auth.getUser re-check, user_profiles.role re-check) and feeds the verified
// user.id directly into this helper.
// ---------------------------------------------------------------------------
export interface WriteAuditInput {
  actor_user_id: string;
  action: string; // dotted scope, e.g. "feature_flag.toggle"
  target_id: string | null;
  before: unknown;
  after: unknown;
  response_status?: number;
  duration_ms?: number;
}

export async function writeAdminAudit(input: WriteAuditInput): Promise<void> {
  try {
    const supabase = await createServerClient();
    // ECC supabase/M-3 fix-a: SECURITY DEFINER RPC binds actor_user_id +
    // occurred_at server-side. input.actor_user_id is preserved in the
    // failure-log context but is not the trusted source of identity.
    const { error } = await supabase.rpc("write_admin_audit", {
      // For server actions there is no HTTP route/verb. We synthesise a stable
      // pseudo-route using `action:<scope>` so reads can filter by action and
      // verb='ACTION' is recognisable as a server-action audit row.
      p_route: `action:${input.action}`,
      p_verb: "ACTION",
      p_request_body: { action: input.action, target_id: input.target_id } as never,
      p_target_id: input.target_id,
      p_before_snapshot: (input.before ?? null) as never,
      p_after_snapshot: (input.after ?? null) as never,
      p_response_status: input.response_status ?? 200,
      p_duration_ms: input.duration_ms ?? 0
    });
    if (error) {
      // RLS or schema drift — degrade silently to caller, surface in logs +
      // telemetry so the silent gap is observable in the admin dashboard.
      console.error("[admin_audit] insert failed:", error.message);
      await trackErrorServer({
        level: "error",
        surface: "web-next",
        message: "admin_audit_write_failed",
        route: `action:${input.action}`,
        user_id: input.actor_user_id,
        properties: { action: input.action, code: error.code }
      });
      await emitEventServer({
        event_type: "admin_audit_write_failed",
        user_id: input.actor_user_id,
        properties: {
          route: `action:${input.action}`,
          verb: "ACTION",
          action: input.action,
          error_message: error.message
        }
      });
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[admin_audit] insert threw:", message);
    await trackErrorServer({
      level: "error",
      surface: "web-next",
      message: "admin_audit_write_failed",
      route: `action:${input.action}`,
      user_id: input.actor_user_id,
      properties: { action: input.action, threw: true }
    });
    await emitEventServer({
      event_type: "admin_audit_write_failed",
      user_id: input.actor_user_id,
      properties: {
        route: `action:${input.action}`,
        verb: "ACTION",
        action: input.action,
        error_message: message
      }
    });
  }
}
