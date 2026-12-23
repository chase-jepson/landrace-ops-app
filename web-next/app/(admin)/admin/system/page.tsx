// Phase 33-17 Task 3a — /admin/system (SC #9).
//
// RSC. Reads metrics_hourly + last 100 errors + DB size via getSystem().
// Three KPI cards (latest p50, p95, error count 24h) over an errors table.
// No write actions — purely diagnostic.

import type { ReactElement } from "react";
import { getSystem, type SystemErrorRow } from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { KPICard } from "@/components/admin/KPICard";
import { requireAdmin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function fmtBytes(n: number): string {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(1)} ${units[i]}`;
}

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

/** Pick the most recent value for a given metric name. */
function latestMetric(rows: { metric: string; value: number | null }[], key: string): number | null {
  const r = rows.find((x) => x.metric === key);
  return r?.value ?? null;
}

const errorColumns: Column<SystemErrorRow>[] = [
  {
    header: "Time",
    render: (e) => (
      <span className="font-mono text-xs text-text-secondary">
        {fmtIso(e.occurred_at)}
      </span>
    )
  },
  {
    header: "Level",
    render: (e) => {
      const tone =
        e.level === "fatal" || e.level === "error"
          ? "text-red-400"
          : e.level === "warn"
            ? "text-amber-400"
            : "text-text-secondary";
      return (
        <span className={`font-mono text-xs uppercase ${tone}`}>{e.level}</span>
      );
    }
  },
  {
    header: "Surface",
    render: (e) => <span className="font-mono text-xs">{e.surface}</span>
  },
  {
    header: "Route",
    render: (e) =>
      e.route ? (
        <span className="font-mono text-xs">{e.route}</span>
      ) : (
        <span className="text-text-muted">-</span>
      )
  },
  {
    header: "Message",
    render: (e) => <span className="truncate">{e.message}</span>
  },
  {
    header: "Build",
    render: (e) =>
      e.build_sha ? (
        <span className="font-mono text-xs text-text-muted">
          {e.build_sha.slice(0, 7)}
        </span>
      ) : (
        <span className="text-text-muted">-</span>
      )
  }
];

export default async function SystemPage(): Promise<ReactElement> {
  await requireAdmin();
  const data = await getSystem();
  const p50 = latestMetric(data.latency, "api_latency_p50_ms");
  const p95 = latestMetric(data.latency, "api_latency_p95_ms");
  const fiveXX =
    (latestMetric(data.latency, "errors_count_error") ?? 0) +
    (latestMetric(data.latency, "errors_count_fatal") ?? 0);

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          System
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          API latency rollups, recent errors, and database size.
        </p>
      </header>

      <section className="grid grid-cols-4 gap-6">
        <KPICard
          label="API p50 (ms)"
          value={p50 !== null ? Math.round(p50) : "-"}
        />
        <KPICard
          label="API p95 (ms)"
          value={p95 !== null ? Math.round(p95) : "-"}
          accent="#f59e0b"
        />
        <KPICard
          label="Errors (last hour)"
          value={fiveXX || 0}
          accent="#ef4444"
        />
        <KPICard
          label="DB size"
          value={fmtBytes(data.db_size_bytes)}
          accent="#06b6d4"
        />
      </section>

      <section>
        <h2 className="mb-4 text-base font-semibold text-text-primary">
          Recent errors (last 100)
        </h2>
        <AdminTable
          columns={errorColumns}
          rows={data.recent_errors}
          keyOf={(e) => e.id}
          emptyTitle="No errors in the last 100 records"
        />
      </section>
    </div>
  );
}
