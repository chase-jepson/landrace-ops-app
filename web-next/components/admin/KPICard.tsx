// Phase 33-15 Task 1 — KPI card primitive for the /admin overview grid.
//
// Card height is locked to --admin-kpi-card-height (160px in globals.css).
// The card renders 4 stacked rows: tiny uppercase label, large value, optional
// unit, and a delta-percentage + Sparkline pair on the bottom row.
//
// SP-4 surface: rounded-lg + neutral-900 background + neutral-800 border.
// Same surface used by every admin card primitive so the grid reads as one
// consistent material.

import type { ReactElement } from "react";
import { Sparkline } from "./Sparkline";
import type { KpiSparkPoint } from "@/lib/admin/client";

export function KPICard({
  label,
  value,
  unit,
  deltaPct,
  spark,
  accent = "#10b981"
}: {
  label: string;
  value: number | string;
  unit?: string;
  deltaPct?: number;
  spark?: KpiSparkPoint[];
  accent?: string;
}): ReactElement {
  const deltaColor =
    deltaPct === undefined
      ? "text-text-muted"
      : deltaPct >= 0
        ? "text-emerald-400"
        : "text-red-400";
  const deltaSign = deltaPct === undefined ? "" : deltaPct >= 0 ? "+" : "";

  return (
    <div
      className="flex min-w-0 flex-col justify-between rounded-lg border border-border bg-bg-elevated p-4"
      style={{ height: "var(--admin-kpi-card-height, 160px)" }}
    >
      <div className="truncate font-mono text-[10px] uppercase tracking-wider text-text-muted">
        {label}
      </div>
      <div className="flex min-w-0 items-end gap-2">
        {/* Smaller base size on mobile so $ amounts and 0.00% don't overflow
            narrow tiles; bumps back up at md+ where there's room. */}
        <span className="min-w-0 truncate text-2xl font-semibold leading-tight tracking-[-0.02em] text-text-primary md:text-[28px]">
          {value}
        </span>
        {unit ? (
          <span className="mb-1 font-mono text-xs text-text-secondary">{unit}</span>
        ) : null}
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className={`shrink-0 font-mono text-xs ${deltaColor}`}>
          {deltaPct !== undefined ? `${deltaSign}${deltaPct.toFixed(1)}%` : "—"}
        </span>
        <div className="w-24 max-w-full">
          <Sparkline data={spark ?? []} color={accent} />
        </div>
      </div>
    </div>
  );
}
