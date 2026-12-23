"use client";

import { useActionState } from "react";
import { setSeatCapAction } from "@/lib/admin/set-seat-cap-action";

interface SetSeatCapFormProps {
  orgId: string;
  currentCap: number;
}

export function SetSeatCapForm({ orgId, currentCap }: SetSeatCapFormProps) {
  const [state, formAction, isPending] = useActionState(setSeatCapAction, undefined);

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="org_id" value={orgId} />
      <input
        type="number"
        name="seat_cap"
        defaultValue={currentCap}
        min={0}
        className="w-20 rounded border border-border bg-bg-base px-2 py-1 text-sm text-text-primary"
        aria-label="Seat cap"
      />
      <button
        type="submit"
        disabled={isPending}
        className="rounded-[var(--radius-pill)] border border-border px-3 py-1 text-xs hover:bg-bg-elevated disabled:opacity-50"
      >
        {isPending ? "Saving..." : "Save"}
      </button>
      {state && !state.ok && (
        <span className="text-xs text-destructive" role="alert">
          {state.error}
        </span>
      )}
      {state?.ok && (
        <span className="text-xs text-mint" role="status">
          Saved
        </span>
      )}
    </form>
  );
}
