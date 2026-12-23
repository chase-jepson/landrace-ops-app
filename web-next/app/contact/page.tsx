import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { Mail, ArrowRight } from "lucide-react";

export const metadata: Metadata = {
  title: "Contact",
  description:
    "Get in touch with the Landrace Ops team. Questions about training, Market Scan, or your account reach real operators directly, with answers usually within one business day.",
  robots: { index: true, follow: true },
};

const SUPPORT_EMAIL = "support@landraceops.com";

export default function ContactPage(): ReactElement {
  return (
    <article className="mx-auto flex max-w-2xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Contact
        </p>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-text-primary md:text-4xl">
          Get in touch.
        </h1>
        <p className="text-base leading-relaxed text-text-secondary md:text-lg">
          Questions about training, Market Scan, or your account? Reach the team
          directly. We answer fast, and you will talk to people who have run the
          floor, not a ticket queue.
        </p>
      </header>

      <section className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-6">
        <div className="flex items-start gap-3">
          <Mail className="mt-0.5 h-5 w-5 shrink-0 text-mint" aria-hidden />
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold text-text-primary">Email</h2>
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="text-sm font-medium text-mint underline-offset-2 hover:underline"
            >
              {SUPPORT_EMAIL}
            </a>
            <p className="text-sm text-text-secondary">
              Support, sales, and partnerships. Expect a reply within one
              business day.
            </p>
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <p className="text-sm text-text-secondary">
          Already have an account? Manage your training and reports from your{" "}
          <Link
            href="/profile"
            className="font-medium text-mint underline-offset-2 hover:underline"
          >
            profile
          </Link>
          .
        </p>
        <div className="pt-2">
          <Link
            href="/signup"
            className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            Lead your market
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </section>
    </article>
  );
}
