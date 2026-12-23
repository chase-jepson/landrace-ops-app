import type { ReactElement } from "react";
import Link from "next/link";
import { getVisibleNavHrefs } from "@/components/sidebar-nav-server";

interface FooterLink {
  href: string;
  label: string;
}

interface FooterViewProps {
  /** Allow-list of hrefs the current viewer may see, from getVisibleNavHrefs(). */
  visibleHrefs: string[];
  /** Company links the caller has decided exist (graceful omission of unbuilt pages). */
  companyLinks: FooterLink[];
}

/** Candidate Product links, filtered by visibleHrefs so feature-flagged
 *  surfaces (Market Scan, Curated Catalog, Landrace Trivia) auto-hide when
 *  their flag is off. Admins always see every surface (getVisibleNavHrefs
 *  returns the full tree for them). */
const PRODUCT_LINKS: FooterLink[] = [
  { href: "/operations-academy", label: "Operations Academy" },
  { href: "/market-scan", label: "Market Scan" },
  { href: "/curated-catalog", label: "Curated Catalog" },
  { href: "/trivia", label: "Landrace Trivia" },
];

/** Legal pages always exist, so they are always shown. */
const LEGAL_LINKS: FooterLink[] = [
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

function FooterColumn({
  heading,
  links,
}: {
  heading: string;
  links: FooterLink[];
}): ReactElement | null {
  if (links.length === 0) return null;
  return (
    <nav aria-label={heading} className="flex flex-col gap-2">
      <h2 className="text-sm font-semibold text-text-primary">{heading}</h2>
      <ul className="flex flex-col gap-2 text-sm text-text-muted">
        {links.map((link) => (
          <li key={link.href}>
            <Link href={link.href} className="hover:text-text-primary">
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Pure presentational footer. No async, no server-only imports - safe to unit
 * test in jsdom. Product column is filtered by the allow-list; Company column
 * renders only the links it is given; Legal column is always shown.
 */
export function FooterView({ visibleHrefs, companyLinks }: FooterViewProps): ReactElement {
  const productLinks = PRODUCT_LINKS.filter((link) => visibleHrefs.includes(link.href));
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-border text-text-muted">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 px-6 py-12">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
          <FooterColumn heading="Product" links={productLinks} />
          <FooterColumn heading="Company" links={companyLinks} />
          <FooterColumn heading="Legal" links={LEGAL_LINKS} />
        </div>
        <p className="text-xs text-text-muted">© {year} Landrace Ops</p>
      </div>
    </footer>
  );
}

/** Company pages that exist today (#348). /blog stays out until it has seed
 *  content (an empty blog reads worse than none). */
const COMPANY_LINKS: FooterLink[] = [
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
];

/**
 * Async server wrapper: fetches the per-request allow-list and renders
 * FooterView. Every Product link is gated through the single visibleHrefs
 * filter from getVisibleNavHrefs() - flag-gated surfaces auto-hide when off,
 * and admins see them all.
 */
export async function Footer(): Promise<ReactElement> {
  const visibleHrefs = await getVisibleNavHrefs();
  return <FooterView visibleHrefs={visibleHrefs} companyLinks={COMPANY_LINKS} />;
}
