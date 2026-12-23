// user-metrics-refresh Edge Function (Wave 10, ECC database/M-9).
//
// Invoked by pg_cron hourly via pg_net. Calls
// public.refresh_user_metrics() which does a full rebuild of
// public.user_metrics from auth.users + user_profiles + events +
// payments. The triggers in 20260503230000_user_metrics_precompute.sql
// keep the table real-time between cron ticks; this cron is the safety
// net for missed events / new event types / schema drift.
//
// Auth: service_role only (matches admin-alerts + stripe-reconcile).
//
// Returns: {ok: true, rows_refreshed: <int>, ms: <int>}
//          {ok: false, error: <string>} on RPC failure.

import { createServiceRoleClient } from "../_shared/supabase_admin.ts";
import { requireServiceRole } from "../_shared/require_service_role.ts";

interface RefreshResult {
  ok: boolean;
  rows_refreshed?: number;
  ms?: number;
  error?: string;
}

Deno.serve(async (req) => {
  const denied = requireServiceRole(req);
  if (denied) return denied;

  const db = createServiceRoleClient();
  const startedAt = Date.now();

  const { data, error } = await db.rpc("refresh_user_metrics");
  const ms = Date.now() - startedAt;

  let body: RefreshResult;
  if (error) {
    console.error("[user-metrics-refresh] RPC failed:", error.message);
    body = { ok: false, error: error.message, ms };
  } else {
    body = {
      ok: true,
      rows_refreshed: typeof data === "number" ? data : 0,
      ms,
    };
  }

  return new Response(JSON.stringify(body), {
    status: body.ok ? 200 : 500,
    headers: { "Content-Type": "application/json" },
  });
});
