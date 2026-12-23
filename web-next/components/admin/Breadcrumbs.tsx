// Phase 33-14 Task 3 — admin breadcrumbs.
//
// Auto-derives crumbs from the current pathname. Drops the leading "admin"
// segment because it's implicit in the shell, and humanizes each remaining
// segment ("audit-log" → "Audit Log"). Every crumb except the last links to
// its own intermediate path so the user can step back any number of levels.
//
// Pure client component (uses usePathname); has no data dependency on the
// page below, which means it stays mounted across admin sub-page navigations
// and doesn't flash.
"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

function humanize(segment: string): string {
  return segment.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function Breadcrumbs() {
  const pathname = usePathname() ?? "";
  const segments = pathname.split("/").filter(Boolean);
  // Phase 33.x option-A: Breadcrumbs lives in the global topbar. Self-gate
  // so the component renders nothing on non-admin routes — the server slot
  // also gates this, but the server-side x-pathname header doesn't always
  // propagate cleanly through OpenNext on Cloudflare Workers. Defense in
  // depth.
  if (segments[0] !== "admin") return null;
  // Strip the leading "admin". The PageTitle ("Admin") IS the clickable
  // root in the topbar, so we don't repeat it as a breadcrumb anchor here.
  // Render only the trail beneath: " > Tools > Compare" etc.
  const relevant = segments.slice(1);

  // /admin exactly: no trail, no chevron, render nothing — the page title
  // alone tells the viewer where they are.
  if (relevant.length === 0) return null;

  return (
    <nav className="flex items-center gap-2 text-xs text-text-secondary" aria-label="Breadcrumb">
      {relevant.map((seg, i) => {
        const href = `/admin/${relevant.slice(0, i + 1).join("/")}`;
        const isLast = i === relevant.length - 1;
        return (
          <span key={href} className="flex items-center gap-2">
            <ChevronRight size={12} className="text-text-muted" aria-hidden="true" />
            {isLast ? (
              <span className="text-text-primary">{humanize(seg)}</span>
            ) : (
              <Link href={href} className="hover:text-text-primary">
                {humanize(seg)}
              </Link>
            )}
          </span>
        );
      })}
    </nav>
  );
}
