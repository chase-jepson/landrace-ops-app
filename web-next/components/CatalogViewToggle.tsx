"use client";

import { useState, type ReactElement } from "react";
import { LayoutGrid, Rows } from "lucide-react";
import { cn } from "@/lib/cn";

interface CatalogViewToggleProps {
  initialView: "table" | "card";
}

export function CatalogViewToggle({ initialView }: CatalogViewToggleProps): ReactElement {
  const [view, setView] = useState<"table" | "card">(initialView);

  function setCatalogView(next: "table" | "card"): void {
    if (next === view) return;
    setView(next);
    // Update the data attribute directly, both layouts are already in the DOM,
    // CSS in globals.css controls visibility. Instant swap, no re-fetch.
    if (typeof document !== "undefined") {
      const root = document.getElementById("catalog-view-root");
      if (root) root.setAttribute("data-current-view", next);
    }
    // Persist preference. Non-httpOnly cookie per D-04 pattern. 1-year max-age.
    const secure = typeof window !== "undefined" && window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `catalog_view=${next}; path=/; max-age=31536000; samesite=lax${secure}`;
  }

  const btn = (mode: "table" | "card", Icon: typeof LayoutGrid, label: string) => {
    const active = view === mode;
    return (
      <button
        type="button"
        onClick={() => setCatalogView(mode)}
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
      aria-label="Catalog view"
      className="inline-flex items-center gap-1"
    >
      {btn("table", Rows, "Table")}
      {btn("card", LayoutGrid, "Card")}
    </div>
  );
}
