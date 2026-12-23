import type { Metadata } from "next";
import type { ReactElement } from "react";

export const metadata: Metadata = {
  title: "Terms of Service",
  robots: { index: true, follow: true },
};

const LAST_UPDATED = "2026-06-17";

export default function TermsPage(): ReactElement {
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-6 px-6 py-10 text-sm leading-6 text-text-primary">
      <header className="flex flex-col gap-2">
        <h1 className="text-3xl leading-tight font-semibold text-text-primary">
          Terms of Service
        </h1>
        <p className="text-xs text-text-secondary">Last updated: {LAST_UPDATED}</p>
      </header>

      <section className="flex flex-col gap-3">
        <p>
          These Terms of Service (&quot;Terms&quot;) govern your access to and use
          of Landrace Ops (&quot;the Service&quot;). By creating an account or
          using the Service you agree to these Terms.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">1. Eligibility</h2>
        <p>
          You must be at least 21 years old and authorized to access cannabis
          retail business tooling in your jurisdiction. By registering you confirm
          that you meet these requirements.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">2. Accounts</h2>
        <p>
          You are responsible for keeping your credentials secure and for all
          activity under your account. Notify us promptly of any unauthorized
          access. We may suspend accounts that violate these Terms or that we
          reasonably suspect of abuse.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">3. Acceptable use</h2>
        <ul className="list-disc space-y-2 pl-6">
          <li>Do not attempt to access, scrape, or reverse-engineer the Service outside its public interfaces.</li>
          <li>Do not submit content that is unlawful, infringing, or that you do not have permission to share.</li>
          <li>Do not use the Service to harass, defame, or target specific individuals.</li>
          <li>Do not circumvent rate limits or anti-abuse mechanisms.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">4. Content ownership</h2>
        <p>
          You retain ownership of the menus, files, and data you upload. By
          submitting content you grant us a non-exclusive license to host,
          process, and display that content as necessary to operate the Service
          and generate the reports you request.
        </p>
        <p>
          We own the Service itself, including our catalog data, scoring models,
          rubrics, and aggregated analytics.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">5. Third-party data and accuracy</h2>
        <p>
          Catalog and competitive data comes from a combination of first-party
          curation and third-party sources (dispensary menus, POS systems, public
          web pages). We work hard to keep it accurate but cannot guarantee
          completeness or freshness. Use the Service as decision support, not as
          a sole source of truth for compliance or financial decisions.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">6. Disclaimers</h2>
        <p>
          THE SERVICE IS PROVIDED &quot;AS IS&quot; AND &quot;AS AVAILABLE&quot;
          WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED, INCLUDING
          BUT NOT LIMITED TO MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE,
          OR NON-INFRINGEMENT.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">7. Limitation of liability</h2>
        <p>
          To the maximum extent permitted by law, Landrace Ops shall not be
          liable for indirect, incidental, special, or consequential damages, or
          lost profits, even if advised of the possibility. Our total liability
          for any claim arising from the Service is limited to $100.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">8. Termination</h2>
        <p>
          You may delete your account at any time by emailing{" "}
          <a href="mailto:support@landraceops.com" className="text-mint underline">
            support@landraceops.com
          </a>
          . We may suspend or terminate accounts that violate these Terms, with
          notice where practicable.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">9. Changes</h2>
        <p>
          We may update these Terms as the Service evolves. Material changes
          will be announced via email to active account holders and the updated
          date will appear above. Continued use after an update constitutes
          acceptance.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl leading-7 font-semibold">10. Contact</h2>
        <p>
          Questions:{" "}
          <a href="mailto:support@landraceops.com" className="text-mint underline">
            support@landraceops.com
          </a>
        </p>
      </section>
    </article>
  );
}
