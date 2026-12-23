// Pure handler core for the admin-alerts Edge Function.
//
// Split out from index.ts so we can test the dedup + cooldown logic with
// injected fakes. index.ts is a 5-line wrapper that wires up the real
// service-role client + sendAlertEmail + ALL_CONDITIONS.

import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.104.0";
import type { ConditionKey, ConditionResult } from "./conditions.ts";

export const COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes — re-remind on sustained issues

export interface AlertSink {
  (e: { conditionKey: string; context: Record<string, unknown> }): Promise<
    { id: string } | null
  >;
}

export interface RunAlertsOutput {
  evaluated: number;
  fired: number;
  results: Record<string, unknown>;
}

export async function runAlerts(
  db: SupabaseClient,
  evaluators: Record<ConditionKey, (db: SupabaseClient) => Promise<ConditionResult>>,
  send: AlertSink,
): Promise<RunAlertsOutput> {
  let fired = 0;
  const results: Record<string, unknown> = {};
  const keys = Object.keys(evaluators) as ConditionKey[];

  for (const key of keys) {
    try {
      const result = await evaluators[key](db);

      const { data: stateRow } = await db
        .from("alert_conditions_state")
        .select("currently_firing, last_fired_at")
        .eq("condition_key", key)
        .single();

      const wasFiring: boolean = stateRow?.currently_firing ?? false;
      const lastFiredAtMs = stateRow?.last_fired_at
        ? Date.parse(stateRow.last_fired_at as string)
        : 0;

      let sent = false;
      if (result.firing) {
        const cooledDown = Date.now() - lastFiredAtMs > COOLDOWN_MS;
        if (!wasFiring || cooledDown) {
          await send({ conditionKey: key, context: result.context });
          fired++;
          sent = true;
        }
      }

      const nowIso = new Date().toISOString();
      await db
        .from("alert_conditions_state")
        // deno-lint-ignore no-explicit-any
        .upsert(
          {
            condition_key: key,
            currently_firing: result.firing,
            last_fired_at: sent
              ? nowIso
              : (stateRow?.last_fired_at as string | undefined) ?? null,
            last_payload: result.context,
            updated_at: nowIso,
            // deno-lint-ignore no-explicit-any
          } as any,
          { onConflict: "condition_key" },
        );

      results[key] = { firing: result.firing, sent };
    } catch (err) {
      // Phase 35 punchlist (33-13b): structured PostgrestError logging.
      // Throwing a PostgrestError through `String()` produces "[object
      // Object]" — useless for diagnosing schema drift. Pull the named
      // fields explicitly and surface them in both the console log and
      // the per-condition result so /admin/alerts can show why a
      // condition is permanently broken instead of permanently silent.
      const detail = describeError(err);
      console.error(`condition ${key} failed:`, detail);
      results[key] = { error: detail };
    }
  }

  return { evaluated: keys.length, fired, results };
}


// ---------------------------------------------------------------------------
// Phase 35 punchlist (33-13b) — error-detail extractor.
// Recognizes the shape Supabase-js v2 throws for PostgREST failures:
//   { code, message, details, hint }
// Falls back to `Error.message` for plain errors and stringification for
// anything else.
// ---------------------------------------------------------------------------

interface NormalizedErrorDetail {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
}

function describeError(err: unknown): NormalizedErrorDetail {
  if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    const out: NormalizedErrorDetail = {
      message:
        typeof e.message === "string" && e.message.length > 0
          ? e.message
          : "(no message)",
    };
    if (typeof e.code === "string") out.code = e.code;
    if (typeof e.details === "string") out.details = e.details;
    if (typeof e.hint === "string") out.hint = e.hint;
    return out;
  }
  return { message: String(err) };
}
