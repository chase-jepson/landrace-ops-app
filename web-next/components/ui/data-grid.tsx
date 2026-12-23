import { Fragment, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";

export interface DataGridColumn<T> {
  key: keyof T | string;
  header: string;
  render?: (row: T, index: number) => ReactNode;
  className?: string;
  headerClassName?: string;
}

export interface DataGridProps<T> {
  columns: DataGridColumn<T>[];
  rows: T[];
  page?: number;
  pageCount?: number;
  onPageChange?: (page: number) => void;
  emptyMessage?: ReactNode;
  rowKey?: (row: T, index: number) => string | number;
  className?: string;
  /** When false, the grid skips its internal max-height + overflow, the
   *  page itself owns scroll. Plan 29-14 (D-29-14-09). Default true keeps
   *  existing callers untouched. */
  scrollable?: boolean;
  /** Plan 29.1 (D-11, MOB-08): responsive mobile treatment.
   *   - `false` / omitted → no mobile treatment (default).
   *   - `true` / `"sticky-col"` → overflow-x-auto + sticky first column + right-edge mask fade.
   *   - `"scroll-only"` → overflow-x-auto + right-edge mask fade, NO sticky column.
   *  Plan 29.1-08 (Gate 1 re-walk issue 3): CatalogTable needs scroll-only (29.1-07 reverted
   *  sticky by dropping responsive entirely, which also killed horizontal scroll). Splitting
   *  the prop keeps DispensaryTable's sticky-col behavior intact while letting CatalogTable
   *  opt into scroll without the pinned lead column. */
  responsive?: boolean | "scroll-only" | "sticky-col";
  /** Plan 29-13: when set, each row becomes keyboard-interactive (button
   *  semantics via role=button, Enter/Space activate, visible focus ring,
   *  pointer cursor). Used by /curated-catalog to open the detail drawer
   *  on row click. */
  onRowClick?: (row: T) => void;
  /** Phase 3.6 a11y H-3 + H-11: when `onRowClick` is set, screen readers
   *  read the row's aria-label. Without this, every row announced
   *  "View details, button" with no way to tell rows apart. Consumers
   *  pass a per-row label like "View details for Pink Lemonade by Lavinia".
   *  Falls back to "View details" only if not provided. */
  getRowLabel?: (row: T) => string;
  "data-testid"?: string;
}

export function DataGrid<T>({
  columns,
  rows,
  page,
  pageCount,
  onPageChange,
  emptyMessage = "No results",
  rowKey,
  className,
  scrollable = true,
  responsive = false,
  onRowClick,
  getRowLabel,
  ...rest
}: DataGridProps<T>) {
  const showPagination =
    typeof page === "number" && typeof pageCount === "number" && pageCount > 1;

  // Plan 29.1-08 (Gate 1 re-walk issue 3): unify responsive truthy check +
  // split sticky-col vs scroll-only. `true` preserves 29.1-07 semantics
  // (= sticky-col) for existing callers (DispensaryTable).
  const responsiveOn = responsive !== false && responsive !== undefined;
  const stickyCol = responsive === true || responsive === "sticky-col";

  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-[var(--radius-card)] border border-border bg-bg-elevated shadow-[var(--shadow-card)]",
        responsiveOn &&
          "[mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] md:[mask-image:none]",
        // Plan 29.1-08 (Gate 1 re-walk issue 4): scope class for the
        // [data-sticky-first] zebra rules in globals.css (restores
        // alternating bg on the sticky first column).
        responsiveOn && "data-grid-responsive",
        className
      )}
      {...rest}
    >
      <div
        className={cn(
          scrollable && "max-h-[560px] overflow-auto",
          responsiveOn && "overflow-x-auto md:overflow-x-visible"
        )}
      >
        <table className="w-full border-collapse">
          <thead className="sticky top-0 z-[var(--z-sticky)]">
            <tr>
              {columns.map((col, idx) => (
                <th
                  key={String(col.key)}
                  {...(stickyCol && idx === 0 ? { "data-sticky-first": "" } : {})}
                  className={cn(
                    "whitespace-nowrap border-b border-border bg-sidebar-bg px-4 py-3 text-left text-[10px] font-semibold uppercase tracking-[0.08em] text-text-muted",
                    // Plan 29.1-07 (Gate 1 issue 3b): bump z-index 10 → 20 so the
                    // sticky header cell sits above hover/zebra overlays on the
                    // next column as rows scroll horizontally. bg-sidebar-bg is
                    // a solid theme token (no alpha) across all 4 themes.
                    // Plan 29.1-08 (Gate 1 re-walk issue 3): sticky only applies
                    // in `sticky-col` mode; `scroll-only` skips sticky entirely.
                    stickyCol &&
                      idx === 0 &&
                      "sticky left-0 z-20 bg-sidebar-bg shadow-[2px_0_4px_-2px_rgba(0,0,0,0.4)] md:static md:shadow-none md:z-auto",
                    col.headerClassName
                  )}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td
                  colSpan={columns.length}
                  className="px-4 py-10 text-center text-sm text-text-muted"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, i) => (
                <tr
                  key={rowKey ? rowKey(row, i) : i}
                  className={cn(
                    "odd:bg-bg-elevated even:bg-surface-1/40 hover:bg-mint-soft/20",
                    onRowClick &&
                      "cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-mint-glow"
                  )}
                  {...(onRowClick
                    ? {
                        role: "button",
                        tabIndex: 0,
                        // Phase 3.6 a11y H-3 + H-11: per-row aria-label so
                        // screen readers can disambiguate which row the
                        // user is about to activate.
                        "aria-label": getRowLabel
                          ? getRowLabel(row)
                          : "View details",
                        onClick: () => onRowClick(row),
                        onKeyDown: (e: KeyboardEvent<HTMLTableRowElement>) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            onRowClick(row);
                          }
                        }
                      }
                    : {})}
                >
                  {columns.map((col, colIdx) => (
                    <td
                      key={String(col.key)}
                      {...(stickyCol && colIdx === 0 ? { "data-sticky-first": "" } : {})}
                      className={cn(
                        "px-4 py-3 text-sm",
                        // First-col primary default applies only when the
                        // column doesn't explicitly opt in to its own color.
                        col.className
                          ? col.className
                          : colIdx === 0
                            ? "font-medium text-text-primary"
                            : "text-text-secondary",
                        // Plan 29.1 sticky-first-column rail (MOB-08).
                        // Plan 29.1-07 (Gate 1 issue 3b): bump z-index 10 → 20 so the
                        // sticky first cell sits above the hover/stripe overlays
                        // painted on neighboring cells during horizontal scroll.
                        // Plan 29.1-08 (Gate 1 re-walk issue 3): sticky only applies
                        // in `sticky-col` mode; `scroll-only` skips sticky entirely.
                        // Plan 29.1-08 (Gate 1 re-walk issue 4): no unconditional
                        // bg-bg-elevated here, the zebra bg is now driven by
                        // [data-sticky-first] rules in globals.css so even-index
                        // rows keep their bg-surface-1/40 shade on the sticky col.
                        stickyCol &&
                          colIdx === 0 &&
                          "sticky left-0 z-20 shadow-[2px_0_4px_-2px_rgba(0,0,0,0.4)] md:static md:shadow-none md:z-auto"
                      )}
                    >
                      {col.render ? col.render(row, i) : (row as Record<string, ReactNode>)[String(col.key)] ?? null}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      {showPagination ? (
        <div className="flex items-center justify-end gap-1.5 border-t border-border bg-bg-elevated p-3">
          {Array.from({ length: pageCount! }, (_, i) => i + 1).map((p) => (
            <Fragment key={p}>
              <Button
                variant="page"
                size="sm"
                data-active={p === page ? "true" : undefined}
                onClick={() => onPageChange?.(p)}
                aria-label={`Page ${p}`}
                aria-current={p === page ? "page" : undefined}
              >
                {p}
              </Button>
            </Fragment>
          ))}
        </div>
      ) : null}
    </div>
  );
}
