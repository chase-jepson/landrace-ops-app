"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactElement } from "react";
import { cn } from "@/lib/cn";

export interface TabDef {
  id: string;
  label: string;
}

export interface TabBarProps {
  tabs: TabDef[];
  defaultTab: string;
}

/**
 * TabBar, URL-driven tab strip for the paid report.
 * Applies the same visual tokens as components/ui/tabs (mint active border,
 * text-text-secondary inactive) but drives selection via `?tab=...` search
 * params so tab state is shareable. Plan 32-13, Task 1 (Phase 29 reconciliation:
 * tabs must be a styled application of the design-system tokens).
 */
export function TabBar({ tabs, defaultTab }: TabBarProps): ReactElement {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const active = searchParams?.get("tab") ?? defaultTab;

  return (
    <nav
      aria-label="Report sections"
      className="inline-flex items-center gap-1 overflow-x-auto py-2"
      data-testid="tabbar"
    >
      {tabs.map((t) => {
        const isActive = t.id === active;
        const params = new URLSearchParams(
          searchParams ? Array.from(searchParams.entries()) : [],
        );
        params.set("tab", t.id);
        const href = `${pathname ?? ""}?${params.toString()}`;
        return (
          <Link
            key={t.id}
            href={href}
            aria-current={isActive ? "page" : undefined}
            data-testid={`tab-${t.id}`}
            data-active={isActive ? "true" : "false"}
            className={cn(
              "inline-flex items-center gap-2 rounded-[var(--radius-pill)] px-3 py-1.5 text-sm font-medium transition",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
              isActive
                ? "bg-mint-soft text-mint border border-mint-glow"
                : "border border-transparent text-text-secondary hover:bg-bg-elevated hover:text-text-primary",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
