// Phase 33-15 Task 1 — recharts-backed inline sparkline.
//
// Lazy-loads recharts via next/dynamic with `ssr: false`. Rationale:
//   - recharts is ~150KB gzipped; we only want it in admin chunks.
//   - The CI guard (scripts/assert_admin_isolation.ts) explicitly forbids
//     `recharts` in any module reachable from a public "use client"
//     entrypoint. This file lives under web-next/components/admin/, which the
//     guard treats as an admin entrypoint — so recharts is allowed here AND
//     the dynamic-import keeps it out of the SSR pass entirely.
//   - `ssr: false` is the contract the threat model (T-32-15-02) relies on.
"use client";

import dynamic from "next/dynamic";
import type { ReactElement } from "react";
import type { KpiSparkPoint } from "@/lib/admin/client";

const LineChart = dynamic(
  () => import("recharts").then((m) => ({ default: m.LineChart })),
  { ssr: false }
);
const Line = dynamic(
  () => import("recharts").then((m) => ({ default: m.Line })),
  { ssr: false }
);
const ResponsiveContainer = dynamic(
  () => import("recharts").then((m) => ({ default: m.ResponsiveContainer })),
  { ssr: false }
);

export function Sparkline({
  data,
  color = "#10b981"
}: {
  data: KpiSparkPoint[];
  color?: string;
}): ReactElement {
  if (!data.length) {
    // Reserve the same vertical space whether or not data is present so the
    // KPICard layout doesn't shift between fresh-deploy (no sparklines yet)
    // and live data.
    return <div className="h-10" aria-hidden="true" />;
  }
  return (
    <div className="h-10 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 4, right: 0, bottom: 0, left: 0 }}>
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={1.5}
            dot={false}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
