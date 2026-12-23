// Phase 33-16 Task 1 — sortable column header for AdminTable.
//
// Reads/writes the URL `sort` param as `<key>:<asc|desc>`. Clicking a header
// with a sortKey toggles direction; clicking unsorted seeds asc. The chevron
// indicator only renders when the active sort matches this header's key.
//
// "use client" because URL writes go through `useRouter` from
// next/navigation. Lives under web-next/components/admin/* so the bundle
// isolation guard treats it as an admin-only chunk per SC #14.
"use client";

import type { ReactElement } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, ChevronUp } from "lucide-react";

type Align = "left" | "right" | "center";

export function ColumnHeader({
  label,
  sortKey,
  align = "left"
}: {
  label: string;
  sortKey?: string;
  align?: Align;
}): ReactElement {
  const router = useRouter();
  const params = useSearchParams();

  const currentSort = params.get("sort");
  const [currentKey, currentDir] = currentSort
    ? currentSort.split(":")
    : [null, null];
  const active = sortKey != null && currentKey === sortKey;

  function toggle(): void {
    if (!sortKey) return;
    const nextDir = active && currentDir === "asc" ? "desc" : "asc";
    const u = new URLSearchParams(params.toString());
    u.set("sort", `${sortKey}:${nextDir}`);
    router.push(`?${u.toString()}`);
  }

  const alignClass =
    align === "right"
      ? "text-right"
      : align === "center"
        ? "text-center"
        : "text-left";

  return (
    <th
      onClick={toggle}
      className={
        "px-4 py-2 font-mono text-[10px] uppercase tracking-wider text-text-muted " +
        (sortKey ? "cursor-pointer select-none hover:text-text-secondary " : "") +
        alignClass
      }
      aria-sort={
        active
          ? currentDir === "asc"
            ? "ascending"
            : "descending"
          : undefined
      }
    >
      <span className="inline-flex items-center gap-1">
        {label}
        {active &&
          (currentDir === "asc" ? (
            <ChevronUp size={10} />
          ) : (
            <ChevronDown size={10} />
          ))}
      </span>
    </th>
  );
}
