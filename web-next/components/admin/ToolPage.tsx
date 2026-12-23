// Phase 33-16 Task 2 — shared page shell for /admin/tools/{tool}.
//
// All four tool sub-pages render the same layout: header (title + 24h
// subtitle), 4 KPI cards (tinted by surface color), then a recent-activity
// AdminTable. The only per-tool variance is the title text, the surface
// tint, the KPI label set, and which event_type counters to surface.
//
// Defining this once here keeps the per-tool route file to ~25 lines and
// guarantees consistency. Each route still calls getToolMetrics directly
// so it remains a clean RSC; this file is server-renderable too.

import type { ReactElement, ReactNode } from "react";
import {
  getToolMetrics,
  type Tool,
  type ToolEventRow
} from "@/lib/admin/client";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { KPICard } from "@/components/admin/KPICard";

const RECENT_COLUMNS: Column<ToolEventRow>[] = [
  {
    header: "Time",
    sortKey: "occurred_at",
    render: (r) => (
      <span className="font-mono text-xs text-text-secondary">
        {new Date(r.occurred_at).toISOString().slice(0, 19)}Z
      </span>
    )
  },
  {
    header: "Event",
    render: (r) => <span className="font-semibold">{r.event_type}</span>
  },
  {
    header: "User",
    render: (r) =>
      r.user_email ? (
        <span className="text-xs text-text-secondary">{r.user_email}</span>
      ) : r.user_id ? (
        <span className="font-mono text-xs text-text-muted">
          {r.user_id.slice(0, 8)}
        </span>
      ) : (
        <span className="text-text-muted">anon</span>
      )
  },
  {
    header: "Run",
    render: (r) => {
      const runId = (r.properties as Record<string, unknown> | null)?.run_id;
      return typeof runId === "string" ? (
        <span className="font-mono text-xs">{runId.slice(0, 8)}</span>
      ) : (
        <span className="text-text-muted">—</span>
      );
    }
  }
];

export interface ToolPageKpi {
  /** Human label rendered on the card (e.g. "Runs started"). */
  label: string;
  /** Either an event_type to count from kpis, or "__total__" for the sum. */
  source: string | "__total__";
}

export interface ToolPageProps {
  tool: Tool;
  title: string;
  subtitle: string;
  /** CSS color or var(...) for the KPI accents. */
  accent: string;
  /** Exactly 4 KPI definitions. */
  kpis: ToolPageKpi[];
  emptyTitle: string;
}

export async function ToolPage({
  tool,
  title,
  subtitle,
  accent,
  kpis,
  emptyTitle
}: ToolPageProps): Promise<ReactElement> {
  const m = await getToolMetrics(tool);
  const totals = Object.values(m.kpis).reduce<number>((s, v) => s + v, 0);

  const cards: ReactNode[] = kpis.map((k) => {
    const value = k.source === "__total__" ? totals : (m.kpis[k.source] ?? 0);
    return (
      <KPICard key={k.label} label={k.label} value={value} accent={accent} />
    );
  });

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          {title}
        </h1>
        <p className="mt-1 text-sm text-text-secondary">{subtitle}</p>
      </header>

      <section className="grid grid-cols-4 gap-6">{cards}</section>

      <section>
        <h2 className="mb-4 text-base font-semibold text-text-primary">
          Recent activity
        </h2>
        <AdminTable
          columns={RECENT_COLUMNS}
          rows={m.recent}
          keyOf={(r) => r.id}
          nextCursor={m.next_cursor}
          basePath={`/admin/tools/${tool}`}
          emptyTitle={emptyTitle}
        />
      </section>
    </div>
  );
}
