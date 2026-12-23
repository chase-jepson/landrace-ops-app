"use client";

import type { ReactElement } from "react";
import { Rows, Map as MapIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type DispensaryView = "table" | "map";

interface DispensaryViewToggleProps {
  value: DispensaryView;
  onChange: (view: DispensaryView) => void;
}

// Plan 29-14 v4: table + map toggle matching CatalogViewToggle. Table uses
// Rows (same icon as catalog's table view) so the visual language is
// consistent across the two index pages.
export function DispensaryViewToggle({
  value,
  onChange
}: DispensaryViewToggleProps): ReactElement {
  const btn = (mode: DispensaryView, Icon: typeof Rows, label: string) => {
    const active = value === mode;
    return (
      <button
        type="button"
        onClick={() => onChange(mode)}
        aria-pressed={active}
        aria-label={`${label} view`}
        className={cn(
          "flex h-11 w-11 md:h-8 md:w-8 items-center justify-center rounded-[var(--radius-input)] border transition",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
          active
            ? "border-mint-glow bg-mint-soft text-mint"
            : "border-border text-text-secondary hover:border-border-active hover:text-text-primary"
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </button>
    );
  };

  return (
    <div
      role="group"
      aria-label="Dispensary view"
      className="inline-flex items-center gap-1"
    >
      {btn("table", Rows, "Table")}
      {btn("map", MapIcon, "Map")}
    </div>
  );
}
