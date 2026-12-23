// Phase 33-17 Task 3a — /admin/revenue (SC #7).
//
// Client component. Fetches /api/admin/revenue (Next.js proxy → FastAPI),
// renders 3 KPI cards + recent transactions table, and includes the refund
// flow: ConfirmModal with type-to-confirm "refund" → POST to
// /api/admin/revenue/refund → Toast → optimistic table refresh.
//
// Why client: the refund button needs the ConfirmModal + useToast hook.
// page.tsx checks for an admin before it renders this component.
"use client";

import { useCallback, useEffect, useState, type ReactElement } from "react";
import { KPICard } from "@/components/admin/KPICard";
import { AdminTable, type Column } from "@/components/admin/AdminTable";
import { ConfirmModal } from "@/components/admin/ConfirmModal";
import { useToast } from "@/components/admin/Toast";
import type {
  RevenueOverview,
  RevenuePaymentRow
} from "@/lib/admin/client";

function fmtCents(n: number): string {
  return `$${(n / 100).toFixed(2)}`;
}

function fmtIso(iso: string | null): string {
  return iso ? iso.slice(0, 19).replace("T", " ") : "-";
}

export function RevenueClient(): ReactElement {
  const { push } = useToast();
  const [data, setData] = useState<RevenueOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refundTarget, setRefundTarget] = useState<RevenuePaymentRow | null>(
    null
  );

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/revenue", { cache: "no-store" });
      if (!res.ok) {
        setError(`load failed: ${res.status}`);
        return;
      }
      setData((await res.json()) as RevenueOverview);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function doRefund(row: RevenuePaymentRow): Promise<void> {
    const res = await fetch("/api/admin/revenue/refund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        payment_id: row.id,
        reason: "admin_refund"
      })
    });
    if (res.ok) {
      push({ kind: "success", message: "Refund submitted" });
      setRefundTarget(null);
      void load();
    } else {
      const text = await res.text();
      push({ kind: "error", message: `Refund failed: ${text || res.status}` });
    }
  }

  if (error) {
    return (
      <div className="rounded-lg border border-red-800 bg-red-950 p-4 text-sm text-red-200">
        Failed to load revenue: {error}
      </div>
    );
  }
  if (!data) {
    return <div className="text-sm text-text-secondary">Loading...</div>;
  }

  const today = data.daily[0]?.cents ?? 0;
  const last30 = data.daily
    .slice(0, 30)
    .reduce((sum, d) => sum + (d.cents ?? 0), 0);
  const drift = data.drift_state;

  const columns: Column<RevenuePaymentRow>[] = [
    {
      header: "Time",
      render: (p) => (
        <span className="font-mono text-xs">{fmtIso(p.created_at)}</span>
      )
    },
    {
      header: "Status",
      render: (p) => {
        const tone =
          p.status === "succeeded"
            ? "text-emerald-400"
            : p.status === "refunded"
              ? "text-amber-400"
              : "text-text-secondary";
        return (
          <span className={`font-semibold ${tone}`}>{p.status}</span>
        );
      }
    },
    {
      header: "Charge",
      render: (p) =>
        p.external_charge_id ? (
          <span className="font-mono text-xs">
            {p.external_charge_id.slice(0, 14)}...
          </span>
        ) : (
          <span className="text-text-muted">-</span>
        )
    },
    {
      header: "Amount",
      align: "right",
      render: (p) => (
        <span className="font-mono">{fmtCents(p.amount_cents)}</span>
      )
    },
    {
      header: "",
      align: "right",
      render: (p) =>
        p.external_payment_id && p.status !== "refunded" ? (
          <button
            type="button"
            onClick={() => setRefundTarget(p)}
            className="text-xs text-red-400 hover:text-red-300"
          >
            Refund
          </button>
        ) : null
    }
  ];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="text-[28px] font-semibold tracking-[-0.02em] text-text-primary">
          Revenue
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Payment reconciliation dashboard. Refunds write to admin_audit_log.
        </p>
      </header>

      <section className="grid grid-cols-3 gap-6">
        <KPICard label="Today" value={fmtCents(today)} accent="#f59e0b" />
        <KPICard
          label="Last 30 days"
          value={fmtCents(last30)}
          accent="#10b981"
        />
        <KPICard
          label="Payment drift"
          value={drift?.currently_firing ? "FIRING" : "ok"}
          accent={drift?.currently_firing ? "#ef4444" : "#10b981"}
        />
      </section>

      <section>
        <h2 className="mb-4 text-base font-semibold text-text-primary">
          Recent transactions
        </h2>
        <AdminTable
          columns={columns}
          rows={data.recent}
          keyOf={(p) => p.id}
          emptyTitle="No transactions yet"
        />
      </section>

      {refundTarget ? (
        <ConfirmModal
          title="Issue refund?"
          message={`This refunds payment ${refundTarget.external_charge_id ?? refundTarget.id} for ${fmtCents(
            refundTarget.amount_cents
          )}. The action is audit-logged.`}
          typeToConfirm="refund"
          confirmLabel="Refund"
          destructive
          onClose={() => setRefundTarget(null)}
          onConfirm={() => doRefund(refundTarget)}
        />
      ) : null}
    </div>
  );
}
