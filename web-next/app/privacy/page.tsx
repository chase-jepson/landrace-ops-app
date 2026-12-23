import type { Metadata } from "next";
import type { ReactElement } from "react";

export const metadata: Metadata = {
  title: "Privacy Policy",
  robots: { index: true, follow: true },
};

const LAST_UPDATED = "2026-04-24";

export default function PrivacyPage(): ReactElement {
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10 text-sm leading-6 text-text-primary">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight font-semibold text-text-primary">
          Privacy Policy
        </h1>
        <p className="text-xs text-text-secondary">Last updated: {LAST_UPDATED}</p>
      </header>

      <section className="flex flex-col gap-3">
        <p>
          Landrace Ops (&quot;we&quot;, &quot;us&quot;) builds tools and resources for
          cannabis dispensary operators. This policy describes what information we
          collect, how we use it, and the choices you have.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Information we collect</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>
            <strong>Account information.</strong> Your email address and
            (if you sign in with Google) your name and profile photo as provided
            by the identity provider.
          </li>
          <li>
            <strong>Profile preferences.</strong> Theme, home dispensary,
            and other settings you save on your profile page.
          </li>
          <li>
            <strong>Business data you submit.</strong> Menu files (CSV) that
            you provide for the Competitive Market Comparison tool, and
            the reports we generate from them.
          </li>
          <li>
            <strong>Payment information.</strong> Authorize.net handles all card
            details directly; we store only the payment reference, the last four
            digits, and what was bought. We do not receive or store full card numbers.
          </li>
          <li>
            <strong>Usage data.</strong> Standard server logs (IP address,
            user agent, request path, timestamp) retained for security and
            debugging.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">How we use it</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>Provide the services you request (reports, comparisons, saved preferences).</li>
          <li>Send transactional emails (run-queued, report-ready, refund notifications).</li>
          <li>Detect and prevent abuse (rate limits and anomaly checks).</li>
          <li>Improve product quality via aggregate, de-identified usage patterns.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">How we share it</h2>
        <p>
          We do not sell your data. We share it only with service providers
          strictly necessary to operate the platform:
        </p>
        <ul className="list-disc space-y-2 pl-6">
          <li><strong>Supabase</strong> for authentication and database hosting.</li>
          <li><strong>Cloudflare</strong> for web hosting and CDN.</li>
          <li><strong>Railway</strong> for API hosting.</li>
          <li><strong>Authorize.net</strong> for payment processing, where applicable.</li>
          <li><strong>Resend</strong> for transactional email delivery.</li>
          <li><strong>Google</strong>, only if you choose &quot;Continue with Google&quot; for sign-in.</li>
        </ul>
        <p>
          We disclose information when legally required (subpoena, court order,
          or similar process) and will try to notify you first unless prohibited.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Retention</h2>
        <p>
          Account data is retained for as long as your account exists. Comparison
          runs and their reports are retained indefinitely (for your reference)
          unless you request deletion. Server logs are retained for 90 days.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Your choices</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>Update your profile at any time from the Profile page.</li>
          <li>
            Request account and data deletion by emailing{" "}
            <a href="mailto:support@landraceops.com" className="text-mint underline">
              support@landraceops.com
            </a>
            . We&apos;ll delete your account and all associated data within 30 days.
          </li>
          <li>
            Residents of California, Virginia, Colorado, and similar jurisdictions
            have additional rights (access, deletion, opt-out of sale). We don&apos;t
            sell data, and you can exercise the other rights via the same email.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Children</h2>
        <p>
          Landrace Ops is a business tool for adult cannabis retail operators.
          We do not knowingly collect information from anyone under 21. If you
          believe a minor has created an account, contact us and we&apos;ll remove it.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Changes to this policy</h2>
        <p>
          When we make material changes we&apos;ll update the &quot;Last updated&quot;
          date above and, for significant changes, notify account holders by email.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">Contact</h2>
        <p>
          Questions or requests:{" "}
          <a href="mailto:support@landraceops.com" className="text-mint underline">
            support@landraceops.com
          </a>
        </p>
      </section>
    </article>
  );
}
