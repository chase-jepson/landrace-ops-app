// Phase 33-15 Task 1 — tool mini-card for the /admin overview bottom row.
//
// Shows a per-tool surface dot + 2 KPIs in a 2-col dl. Linkable as a whole
// so the entire card is a clickable target into /admin/tools/{slug}.
//
// SP-4 surface (matches KPICard) with a hover affordance via a slightly
// lighter border on hover.

import Link from "next/link";
import type { ReactElement } from "react";

interface ToolKpi {
  label: string;
  value: string | number;
}

export function ToolMiniCard({
  label,
  href,
  tint,
  kpis
}: {
  label: string;
  href: string;
  tint: string;
  kpis: ToolKpi[];
}): ReactElement {
  return (
    <Link
      href={href}
      className="block rounded-lg border border-border bg-bg-elevated p-4 transition-colors hover:border-border"
    >
      <div className="mb-3 flex items-center gap-2">
        <span
          className="h-2 w-2 rounded-full"
          style={{ backgroundColor: tint }}
          aria-hidden="true"
        />
        <h3 className="text-sm font-semibold text-text-primary">{label}</h3>
      </div>
      <dl className="grid grid-cols-2 gap-2">
        {kpis.map((k) => (
          <div key={k.label} className="min-w-0">
            <dt className="truncate font-mono text-[10px] uppercase tracking-wider text-text-muted">
              {k.label}
            </dt>
            <dd className="truncate font-mono text-sm text-text-primary">{k.value}</dd>
          </div>
        ))}
      </dl>
    </Link>
  );
}
