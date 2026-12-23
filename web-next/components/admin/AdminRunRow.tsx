"use client";

import { useState, type ReactElement } from "react";
import {
  type AdminRun,
  refundRun,
  requeueRun,
} from "@/lib/admin/api";

interface AdminRunRowProps {
  row: AdminRun;
  onRowChange: (patch: Partial<AdminRun>) => void;
  onMessage: (msg: string | null) => void;
}

// Status badge styling, neutrals + emerald (accent list item #5) + destructive.
// No 4th full-saturation color (UI-SPEC Color §).
const STATUS_CLASS: Record<AdminRun["status"], string> = {
  pending: "text-text-secondary",
  paid: "text-text-secondary",
  reading: "text-mint",
  scoring: "text-mint",
  completed: "rounded-[var(--radius-pill)] border border-mint px-2 py-0.5 text-mint",
  failed: "text-destructive",
  refunded: "rounded-[var(--radius-pill)] border border-red-500/60 px-2 py-0.5 text-destructive",
};

function formatCost(cents: number): string {
  if (cents === 0) return "$0";
  return `$${Math.round(cents / 100)}`;
}

function formatCreated(iso: string | null): string {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

export function AdminRunRow({
  row,
  onRowChange,
  onMessage,
}: AdminRunRowProps): ReactElement {
  const [requeueConfirm, setRequeueConfirm] = useState(false);
  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [pending, setPending] = useState<string | null>(null);

  async function runAction<T>(
    name: string,
    fn: () => Promise<T>,
  ): Promise<T | null> {
    setPending(name);
    onMessage(null);
    try {
      return await fn();
    } catch (err) {
      onMessage(
        err instanceof Error ? err.message : `Action "${name}" failed.`,
      );
      return null;
    } finally {
      setPending(null);
    }
  }

  async function handleRequeue(): Promise<void> {
    const result = await runAction("requeue", () => requeueRun(row.run_id));
    if (result) {
      onRowChange({ status: "pending" });
      onMessage(`Re-queued ${row.run_id.slice(0, 8)}.`);
    }
    setRequeueConfirm(false);
  }

  async function handleRefund(): Promise<void> {
    const result = await runAction("refund", () => refundRun(row.run_id));
    if (result) {
      onMessage("Refund triggered. Status will update when the webhook fires.");
    }
    setRefundModalOpen(false);
  }

  const isDisabled = pending !== null;
  const showRefund = row.cost_cents > 0 && row.status !== "refunded";

  return (
    <>
      <tr
        className="border-t border-border"
        data-testid={`admin-run-row-${row.run_id}`}
      >
        <td className="py-3 pr-4 font-mono text-xs leading-5 text-text-primary">
          {row.run_id.slice(0, 8)}
        </td>
        <td className="py-3 pr-4">
          <span className={`text-xs leading-5 ${STATUS_CLASS[row.status]}`}>
            {row.status}
          </span>
        </td>
        <td className="py-3 pr-4 text-sm leading-6 text-text-primary">
          {row.owner_email ?? "-"}
        </td>
        <td className="py-3 pr-4 text-sm leading-6 text-text-primary">
          {row.home_store_name ?? "-"}
          {row.home_store_city ? `, ${row.home_store_city}` : ""}
        </td>
        <td className="py-3 pr-4 text-sm leading-6 text-text-primary">
          {formatCost(row.cost_cents)}
        </td>
        <td className="py-3 pr-4 text-xs leading-5 text-text-secondary">
          {formatCreated(row.created_at)}
        </td>
        <td className="py-3 pr-4">
          <div className="flex flex-wrap gap-2">
            {!requeueConfirm ? (
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => setRequeueConfirm(true)}
                className="rounded-[var(--radius-input)] border border-border px-4 py-3 text-xs leading-5 text-text-secondary hover:text-text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-50"
                data-testid={`requeue-${row.run_id}`}
              >
                Re-queue
              </button>
            ) : (
              <button
                type="button"
                disabled={isDisabled}
                onClick={handleRequeue}
                className="rounded-[var(--radius-input)] border border-mint bg-mint px-4 py-3 text-xs leading-5 font-semibold text-bg-base focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-50"
                data-testid={`requeue-confirm-${row.run_id}`}
              >
                {pending === "requeue" ? "Requeuing…" : "Confirm re-queue?"}
              </button>
            )}
            {showRefund ? (
              <button
                type="button"
                disabled={isDisabled}
                onClick={() => setRefundModalOpen(true)}
                className="rounded-[var(--radius-input)] border border-red-500/60 px-4 py-3 text-xs leading-5 text-destructive hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow disabled:opacity-50"
                data-testid={`refund-${row.run_id}`}
              >
                Refund
              </button>
            ) : null}
          </div>
        </td>
      </tr>
      {refundModalOpen ? (
        <ConfirmModal
          title="Trigger refund?"
          body="This calls Stripe's Refund API with reason='admin_manual_refund'. Run status will update when the webhook fires."
          confirmLabel="Refund"
          onConfirm={handleRefund}
          onCancel={() => setRefundModalOpen(false)}
          pending={pending === "refund"}
          testId={`refund-modal-${row.run_id}`}
        />
      ) : null}
    </>
  );
}

interface ConfirmModalProps {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  pending: boolean;
  testId: string;
}

function ConfirmModal({
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
  pending,
  testId,
}: ConfirmModalProps): ReactElement {
  // Modal lives outside the table row via a tbody-escaping <tr><td colspan>,
  // which is ugly HTML but keeps this row component self-contained so tests
  // don't need to mount a portal root.
  return (
    <tr>
      <td colSpan={7}>
        <div
          className="fixed inset-0 z-[var(--z-modal)] flex items-center justify-center bg-bg-base/80"
          role="dialog"
          aria-modal="true"
          data-testid={testId}
        >
          <div className="flex max-w-md flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6 shadow-[var(--shadow-card)]">
            <h3 className="text-xl leading-7 font-semibold text-text-primary">
              {title}
            </h3>
            <p className="text-sm leading-6 text-text-secondary">{body}</p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCancel}
                disabled={pending}
                className="rounded-[var(--radius-input)] border border-border px-4 py-3 text-xs leading-5 text-text-secondary hover:text-text-primary disabled:opacity-50"
                data-testid={`${testId}-cancel`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={pending}
                className="rounded-[var(--radius-input)] border border-red-500/60 px-4 py-3 text-xs leading-5 text-destructive hover:bg-red-500/10 disabled:opacity-50"
                data-testid={`${testId}-confirm`}
              >
                {pending ? "Working…" : confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </td>
    </tr>
  );
}
