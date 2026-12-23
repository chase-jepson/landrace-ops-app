// Phase 33-17 Task 1 — destructive-action confirmation modal (UI-SPEC §14).
//
// Used by admin pages for any destructive action (refund,
// hard-delete). When `typeToConfirm` is provided, the user must literally
// type that string into the input before the confirm button enables — a
// muscle-memory guard against accidental clicks.
//
// Belt-and-suspenders: every destructive action ALSO writes an audit row
// (D-06 middleware or writeAdminAudit). The modal is UX, not security.
"use client";

import { useEffect, useState } from "react";

interface Props {
  title: string;
  message: string;
  /** When set, the input must equal this string before Confirm enables. */
  typeToConfirm?: string;
  confirmLabel?: string;
  /**
   * onConfirm is awaited if it returns a Promise. While the promise is in
   * flight the button shows "Working..." and the modal cannot be dismissed
   * by repeated clicks. The caller decides whether to onClose() afterward.
   */
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
  destructive?: boolean;
}

export function ConfirmModal({
  title,
  message,
  typeToConfirm,
  confirmLabel = "Confirm",
  onConfirm,
  onClose,
  destructive = false
}: Props) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const canConfirm = !typeToConfirm || typed === typeToConfirm;

  // Escape key dismisses (only when not busy — prevents cancelling mid-mutation).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !busy) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  async function click() {
    if (!canConfirm || busy) return;
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="w-[480px] rounded-lg border border-border bg-bg-elevated p-6">
        <h3
          id="confirm-modal-title"
          className="mb-2 text-lg font-semibold text-text-primary"
        >
          {title}
        </h3>
        <p className="mb-4 text-sm text-text-secondary">{message}</p>
        {typeToConfirm && (
          <div className="mb-4">
            <label
              htmlFor="confirm-modal-input"
              className="font-mono text-[10px] uppercase text-text-muted"
            >
              Type <strong>{typeToConfirm}</strong> to confirm
            </label>
            <input
              id="confirm-modal-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoFocus
              className="mt-1 w-full rounded border border-border bg-bg-base px-3 py-2 text-sm text-text-primary focus:border-emerald-500 focus:outline-none"
            />
          </div>
        )}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-md border border-border px-4 py-2 text-sm text-text-secondary hover:bg-surface-1 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={click}
            disabled={!canConfirm || busy}
            className={
              "rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50 " +
              (destructive
                ? "bg-red-500 text-neutral-950 hover:bg-red-400"
                : "bg-emerald-500 text-neutral-950 hover:bg-emerald-400")
            }
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
