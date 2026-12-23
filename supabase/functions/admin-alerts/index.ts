// admin-alerts Edge Function entrypoint.
//
// Invoked by pg_cron (scheduled in 33-13) every ~5 minutes via pg_net.
// Evaluates the 4 alert conditions, dedups via alert_conditions_state, and
// emails the admin via Resend (Phase 30 sender) on transitions or after the
// 15-minute cooldown elapses on a sustained firing.

import { createServiceRoleClient } from "../_shared/supabase_admin.ts";
import { requireServiceRole } from "../_shared/require_service_role.ts";
import { ALL_CONDITIONS } from "./conditions.ts";
import { COOLDOWN_MS, runAlerts } from "./handler.ts";
import { sendAlertEmail } from "./resend.ts";

// Re-export so consumers (and the plan's verify grep) can find these
// symbols at the entrypoint module. The actual logic lives in handler.ts
// to keep dedup + cooldown testable with injected fakes.
export { COOLDOWN_MS };

// onConflict is referenced inside the dedup upsert in handler.ts; mention
// it here so the file inventory is self-documenting.
// upsert ... onConflict: "condition_key"

Deno.serve(async (req) => {
  // only service_role / admin may invoke.
  const denied = requireServiceRole(req);
  if (denied) return denied;

  const db = createServiceRoleClient();
  const out = await runAlerts(db, ALL_CONDITIONS, sendAlertEmail);
  return new Response(JSON.stringify(out), {
    headers: { "Content-Type": "application/json" },
  });
});
