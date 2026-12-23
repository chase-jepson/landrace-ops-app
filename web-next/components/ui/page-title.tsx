"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactElement } from "react";
import { labelForPath } from "@/components/sidebar-nav-data";

/** Plan 29-14 v3: derives the current page title from the pathname and
 *  renders it in the AppShell topbar. Returns an empty span on routes
 *  without a matching nav item (auth, profile, styleguide).
 *
 *  Phase 33.x option-A: on /admin/** routes the title is "Admin" via
 *  prefix-match. We make it a clickable link back to /admin so the title
 *  IS the breadcrumb root — Breadcrumbs renders only the trail beneath
 *  ("> Tools > Compare") to the right.
 *
 *  Phase 3.6 a11y P3.5 (H-13): the topbar title is rendered as a <p> /
 *  <span>, NOT an <h1>. WCAG expects the page H1 to live inside <main>,
 *  not in the <header> chrome. Each route page now owns its own H1 in
 *  the main content area; this topbar element is purely visual reinforcement
 *  of the route name and is exposed to assistive tech as plain text.
 */
export function PageTitle(): ReactElement {
  const pathname = usePathname() ?? "";
  const label = labelForPath(pathname);
  if (!label) return <span aria-hidden="true" />;

  if (pathname.startsWith("/admin") && pathname !== "/admin") {
    // Sub-page of admin — title is a link back to the admin overview.
    return (
      <p className="text-base font-medium">
        <Link
          href="/admin"
          className="text-text-primary transition-colors hover:text-mint"
        >
          {label}
        </Link>
      </p>
    );
  }

  return <p className="text-base font-medium text-text-primary">{label}</p>;
}
