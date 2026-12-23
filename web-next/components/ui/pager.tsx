"use client";

import type { ReactElement } from "react";
import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";

export interface PagerProps {
  /** 1-indexed current page */
  current: number;
  /** Total number of items across all pages */
  total: number;
  /** Items per page */
  pageSize: number;
  /** Called with 1-indexed target page */
  onChange: (page: number) => void;
  /** Optional href builder, renders links instead of buttons (works without JS) */
  hrefFor?: (page: number) => string;
  className?: string;
  "data-testid"?: string;
}

/** Plan 29-14 (D-29-14-04), « ‹ −5 … 47 48 [49] 50 51 … +5 › »
 *
 * Shows ±2 pages around current, ellipses for gaps, first/last + prev/next
 * + ±5 skip. All boundary-clamped. Renders nothing when total fits on one
 * page (pageCount ≤ 1).
 */
export function Pager({
  current,
  total,
  pageSize,
  onChange,
  hrefFor,
  className,
  ...rest
}: PagerProps): ReactElement | null {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (pageCount <= 1) return null;

  const clamp = (n: number) => Math.min(pageCount, Math.max(1, n));
  const goto = clamp(current);

  const window = getWindow(goto, pageCount);

  return (
    <nav
      aria-label="Pagination"
      className={cn(
        "flex flex-wrap items-center gap-1.5 text-sm text-text-secondary",
        className
      )}
      {...rest}
    >
      <PagerButton
        disabled={goto === 1}
        onClick={() => onChange(1)}
        href={hrefFor?.(1)}
        label="First page"
      >
        <ChevronFirst className="h-4 w-4" aria-hidden="true" />
      </PagerButton>
      <PagerButton
        disabled={goto === 1}
        onClick={() => onChange(clamp(goto - 1))}
        href={hrefFor?.(clamp(goto - 1))}
        label="Previous page"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </PagerButton>
      {window.map((entry, idx) => {
        // Plan 29.1-07 (Gate 1 issue 5): below md, hide the far-right
        // "total pages" label (e.g. `10000`) and the ellipsis immediately
        // preceding it. A 5-digit count forced the pager
        // to wrap onto a second row. First-page / prev / 1..5 / ellipsis
        // / next / last-chevron fit cleanly on one row at 375px; the exact
        // last-page NUMBER is one tap away via the »  chevron and sits
        // unchanged on desktop.
        const isFarRightTail =
          idx >= window.length - 2 &&
          typeof entry === "number" &&
          entry === window[window.length - 1] &&
          entry !== goto &&
          window[window.length - 2] === "…";
        const isFarRightGap =
          entry === "…" &&
          idx === window.length - 2 &&
          typeof window[window.length - 1] === "number";
        const hiddenBelowMd = isFarRightTail || isFarRightGap;

        if (entry === "…") {
          return (
            <span
              key={`gap-${idx}`}
              className={cn(
                "px-1 text-text-muted",
                hiddenBelowMd && "hidden md:inline"
              )}
              aria-hidden="true"
            >
              …
            </span>
          );
        }
        return (
          <PagerButton
            key={entry}
            onClick={() => onChange(entry)}
            href={hrefFor?.(entry)}
            isCurrent={entry === goto}
            label={`Page ${entry}`}
            hiddenBelowMd={hiddenBelowMd}
          >
            {entry}
          </PagerButton>
        );
      })}
      <PagerButton
        disabled={goto === pageCount}
        onClick={() => onChange(clamp(goto + 1))}
        href={hrefFor?.(clamp(goto + 1))}
        label="Next page"
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </PagerButton>
      <PagerButton
        disabled={goto === pageCount}
        onClick={() => onChange(pageCount)}
        href={hrefFor?.(pageCount)}
        label="Last page"
      >
        <ChevronLast className="h-4 w-4" aria-hidden="true" />
      </PagerButton>
    </nav>
  );
}

interface PagerButtonProps {
  children: React.ReactNode;
  label: string;
  isCurrent?: boolean;
  disabled?: boolean;
  onClick?: () => void;
  href?: string;
  /** Plan 29.1-07 (Gate 1 issue 5): pin the far-right total-pages button to
   *  desktop only so 5-digit counts don't wrap the pager to two rows at 375px. */
  hiddenBelowMd?: boolean;
}

function PagerButton({
  children,
  label,
  isCurrent,
  disabled,
  onClick,
  href,
  hiddenBelowMd
}: PagerButtonProps): ReactElement {
  const props = {
    "aria-label": label,
    "aria-current": isCurrent ? ("page" as const) : undefined,
    "data-active": isCurrent ? "true" : undefined,
    onClick,
    disabled
  };
  const sizeClasses = cn(
    "min-h-11 min-w-11 md:h-9 md:min-h-9 md:min-w-[2.25rem]",
    hiddenBelowMd && "hidden md:inline-flex"
  );
  if (href && !disabled) {
    return (
      <Button
        asChild
        variant={isCurrent ? "primary" : "ghost"}
        size="sm"
        className={sizeClasses}
      >
        <a href={href} aria-label={label} aria-current={isCurrent ? "page" : undefined}>
          {children}
        </a>
      </Button>
    );
  }
  return (
    <Button
      variant={isCurrent ? "primary" : "ghost"}
      size="sm"
      className={sizeClasses}
      {...props}
    >
      {children}
    </Button>
  );
}

function getWindow(current: number, pageCount: number): Array<number | "…"> {
  // Always show first, last, current, and current ±2.
  const set = new Set<number>();
  set.add(1);
  set.add(pageCount);
  for (let i = current - 2; i <= current + 2; i++) {
    if (i >= 1 && i <= pageCount) set.add(i);
  }
  const sorted = Array.from(set).sort((a, b) => a - b);
  const out: Array<number | "…"> = [];
  for (let i = 0; i < sorted.length; i++) {
    out.push(sorted[i]);
    if (i < sorted.length - 1 && sorted[i + 1] - sorted[i] > 1) {
      out.push("…");
    }
  }
  return out;
}
