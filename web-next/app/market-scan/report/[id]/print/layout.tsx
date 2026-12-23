import type { ReactElement, ReactNode } from "react";

/**
 * Print-only layout for the PDF render route (issue #131). Bypasses the
 * root AppShell so the sidebar / topbar don't leak into the PDF. The
 * root <html>/<body> wrapping is provided by app/layout.tsx; this just
 * passes children through without the chrome.
 *
 * Note: Next.js nests layouts, so the root layout still runs. Its
 * AppShell is rendered, but we override the visible content area below.
 * That means the sidebar still renders in the DOM but the print CSS in
 * globals.css (`@media print { aside, header { display: none } }`) hides
 * it during page.pdf() — Chromium uses the print media type by default.
 */
export default function PrintLayout({
  children,
}: {
  children: ReactNode;
}): ReactElement {
  return <>{children}</>;
}
