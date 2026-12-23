"use client";

import { useState, useTransition } from "react";
import type { ReactElement } from "react";
import { toggleFlag } from "./actions";

interface FlagToggleProps {
  flagKey: string;
  initialEnabled: boolean;
}

export function FlagToggle({ flagKey, initialEnabled }: FlagToggleProps): ReactElement {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function onClick() {
    setError(null);
    startTransition(async () => {
      const r = await toggleFlag(flagKey);
      if (r.ok) setEnabled(r.value);
      else setError(r.error);
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={onClick}
        disabled={isPending}
        aria-pressed={enabled}
        aria-label={`Toggle ${flagKey}`}
        className={
          "inline-flex items-center rounded-[var(--radius-pill)] px-4 py-1.5 text-xs font-medium transition " +
          (enabled
            ? "bg-mint text-bg-base hover:bg-mint/90"
            : "border border-border bg-bg-base text-text-secondary hover:border-mint/50")
        }
      >
        {isPending ? "..." : enabled ? "ON" : "OFF"}
      </button>
      {error ? <span className="text-[11px] text-red-400">{error}</span> : null}
    </div>
  );
}
