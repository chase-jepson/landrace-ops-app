// Phase 33-17 Task 3b — /admin/reports/[id] (SC #6).
//
// RSC. Reads one comparison_run via getReport() and renders:
//   - a header strip (status + tier + cost)
//   - timestamp-derived timing KPIs (queue_wait_ms, work_ms, total_ms)
//   - Phase 35 (33-17 cleanup): real per-stage timings (read_ms,
//     score_ms, render_ms) written by the pipeline executor. NULL for
//     runs that predate the migration; those cards render "-" and the
//     queue/work/total above is the operator's only signal.
//   - the full raw row as a <pre> for the lazy debugger

import type { ReactElement } from "react";
import { notFound } from "next/navigation";
import { getReport } from "@/lib/admin/client";
import { KPICard } from "@/components/admin/KPICard";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtCents(n: number): string {
  return `$${(n / 100).toFixed(2)}`;
}

function fmtMs(n: number | null): string {
  if (n === null || n === undefined) return "-";
  if (n < 1000) return `${Math.round(n)}ms`;
  return `${(n / 1000).toFixed(1)}s`;
}

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

export default async function ReportDetail({
  params,
  searchParams
}: {
  params: Promise<{ id: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement | Response> {
  await requireAdmin();
  const { id } = await params;
  let run;
  try {
    run = await getReport(id);
  } catch (e) {
    if (String(e).includes("404")) notFound();
    throw e;
  }

  // Plan 33-18 — ?format=json branch. The (admin) layout already gated this
  // request via requireAdmin() so the JSON payload is admin-only. Returning
  // a Response from a server-component page is supported by Next.js App
  // Router when the return type is widened to ReactElement | Response.
  const sp = searchParams ? await searchParams : undefined;
  const format = sp?.format;
  const fmtValue = Array.isArray(format) ? format[0] : format;
  if (fmtValue === "json") {
    return new Response(JSON.stringify(run, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      }
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-mono text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Run {id.slice(0, 8)}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Status: <span className="font-semibold">{run.status}</span> · Tier:{" "}
          <span className="font-mono">{run.tier ?? "-"}</span> · Cost:{" "}
          <span className="font-mono">{fmtCents(run.cost_cents)}</span>{" "}
          {run.payment_status ? `(payment: ${run.payment_status})` : ""}
        </p>
      </header>

      <section className="grid grid-cols-3 gap-6">
        <KPICard
          label="Queue wait"
          value={fmtMs(run.queue_wait_ms)}
          accent="#06b6d4"
        />
        <KPICard
          label="Work time"
          value={fmtMs(run.work_ms)}
          accent="#8b5cf6"
        />
        <KPICard
          label="Total"
          value={fmtMs(run.total_ms)}
          accent="#10b981"
        />
      </section>

      <section className="grid grid-cols-3 gap-6">
        <KPICard
          label="Read menus"
          value={fmtMs(run.read_ms)}
          accent="#f97316"
        />
        <KPICard
          label="Score"
          value={fmtMs(run.score_ms)}
          accent="#eab308"
        />
        <KPICard
          label="Render"
          value={fmtMs(run.render_ms)}
          accent="#84cc16"
        />
      </section>

      <section className="grid grid-cols-3 gap-6">
        <div className="rounded-lg border border-border bg-bg-elevated p-4">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Created
          </div>
          <div className="mt-2 font-mono text-sm text-text-primary">
            {fmtIso(run.created_at)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-bg-elevated p-4">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Started
          </div>
          <div className="mt-2 font-mono text-sm text-text-primary">
            {fmtIso(run.started_at)}
          </div>
        </div>
        <div className="rounded-lg border border-border bg-bg-elevated p-4">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Completed
          </div>
          <div className="mt-2 font-mono text-sm text-text-primary">
            {fmtIso(run.completed_at)}
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-6">
        <div className="rounded-lg border border-border bg-bg-elevated p-4">
          <div className="font-mono text-[10px] uppercase text-text-muted">
            Competitors
          </div>
          <div className="mt-2 font-mono text-sm text-text-primary">
            {run.competitors_read} of {run.competitors_total} read
          </div>
        </div>
      </section>

      <section>
        <h2 className="mb-2 text-base font-semibold text-text-primary">
          Raw row
        </h2>
        <pre className="overflow-x-auto rounded border border-border bg-bg-elevated p-4 font-mono text-xs text-text-secondary">
          {JSON.stringify(run, null, 2)}
        </pre>
      </section>
    </div>
  );
}
