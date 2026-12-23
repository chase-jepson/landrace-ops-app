// Phase 33-17 Task 3a — /admin/alerts (SC #13 alert surface).
//
// RSC. Reads alert_conditions_state via listAlerts() and renders a card per
// condition with currently_firing + last_fired_at + last_payload summary.
// Each card links to /admin/alerts/[key] for the firing history.

import type { ReactElement } from "react";
import Link from "next/link";
import { listAlerts, type AlertRow } from "@/lib/admin/client";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "never";
}

function payloadSummary(p: Record<string, unknown> | null): string {
  if (!p) return "no payload";
  const keys = Object.keys(p);
  if (keys.length === 0) return "{}";
  // Show up to 3 keys to keep cards compact.
  const shown = keys.slice(0, 3).join(", ");
  return keys.length > 3 ? `${shown}, ...` : shown;
}

function AlertCard({ a }: { a: AlertRow }): ReactElement {
  const tone = a.currently_firing
    ? "border-red-800 bg-red-950/40"
    : "border-emerald-900 bg-bg-elevated";
  const dotColor = a.currently_firing ? "bg-red-500" : "bg-emerald-500";

  return (
    <Link
      href={`/admin/alerts/${encodeURIComponent(a.condition_key)}`}
      className={`flex flex-col gap-3 rounded-lg border p-4 transition-colors hover:border-border ${tone}`}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-wider text-text-muted">
          condition
        </span>
        <span className={`h-2 w-2 rounded-full ${dotColor}`} aria-hidden="true" />
      </div>
      <div className="text-base font-semibold text-text-primary">
        {a.condition_key}
      </div>
      <div className="flex flex-col gap-1 font-mono text-xs text-text-secondary">
        <span>
          state:{" "}
          <span className={a.currently_firing ? "text-red-400" : "text-emerald-400"}>
            {a.currently_firing ? "FIRING" : "ok"}
          </span>
        </span>
        <span>last fired: {fmtIso(a.last_fired_at)}</span>
        <span>last checked: {fmtIso(a.last_checked_at)}</span>
        <span className="truncate text-text-muted">
          payload: {payloadSummary(a.last_payload)}
        </span>
      </div>
    </Link>
  );
}

export default async function AlertsPage(): Promise<ReactElement> {
  await requireAdmin();
  const { items } = await listAlerts();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Alerts
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Live state for each alert condition. Click a card for the recent
          firing history.
        </p>
      </header>

      {items.length === 0 ? (
        <div className="rounded-lg border border-border bg-bg-elevated p-12 text-center">
          <div className="text-sm font-semibold text-text-primary">
            No alert conditions registered
          </div>
          <div className="mt-2 text-xs text-text-muted">
            The seed migration registers 4 conditions plus stripe_drift; if
            this list is empty the seed migration did not run.
          </div>
        </div>
      ) : (
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((a) => (
            <AlertCard key={a.condition_key} a={a} />
          ))}
        </section>
      )}
    </div>
  );
}
