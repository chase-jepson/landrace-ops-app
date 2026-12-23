import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { isFeatureEnabled } from "@/lib/feature-flags";

export const metadata: Metadata = {
  title: "About",
  description:
    "Landrace Ops is a set of tools for cannabis dispensary operators: expert-level staff training and competitive menu benchmarking, built for operators who play to win.",
  robots: { index: true, follow: true },
};

export default async function AboutPage(): Promise<ReactElement> {
  const [catalogOn, triviaOn] = await Promise.all([
    isFeatureEnabled("curated_catalog_enabled"),
    isFeatureEnabled("trivia_enabled"),
  ]);

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-col gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Landrace Ops
        </p>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-text-primary md:text-4xl">
          Built for operators who play to win.
        </h1>
        <p className="text-base leading-relaxed text-text-secondary md:text-lg">
          Landrace Ops is a set of tools for running a sharper, more competitive
          dispensary: train your staff to expert level, pressure-test your menu
          against your nearest competition, and make decisions grounded in data,
          not guesswork.
        </p>
      </header>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold text-text-primary">Why we exist</h2>
        <p className="text-sm leading-relaxed text-text-secondary md:text-base">
          Cannabis retail is a margin business in a market that punishes
          mistakes: 280E, Metrc, sealed-state rules, and a customer who needs
          equal parts product education and trust. Most operators are flying
          blind on training and on how they stack up against the store down the
          street. We built the tools we wished we had on the floor.
        </p>
      </section>

      <section className="flex flex-col gap-4">
        <h2 className="text-xl font-semibold text-text-primary">What we build</h2>
        <ul className="flex flex-col gap-3 text-sm leading-relaxed text-text-secondary md:text-base">
          <li>
            <span className="font-semibold text-text-primary">Operations Academy.</span>{" "}
            Role-based cannabis retail training, from the floor to the office,
            each course ending in a shareable certification.
          </li>
          <li>
            <span className="font-semibold text-text-primary">Market Scan.</span>{" "}
            Your menu scored against your nearest competitors across the retail
            dimensions that decide where customers shop, with one prioritized
            action plan.
          </li>
          {catalogOn ? (
            <li>
              <span className="font-semibold text-text-primary">Curated Catalog.</span>{" "}
              A clean, searchable view of the products and brands that move in
              the market.
            </li>
          ) : null}
          {triviaOn ? (
            <li>
              <span className="font-semibold text-text-primary">Landrace Trivia.</span>{" "}
              Live multiplayer trivia for your team: host on a TV, players answer
              from their phones, run it as a sales-meeting opener or training
              reinforcement.
            </li>
          ) : null}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold text-text-primary">How we work</h2>
        <p className="text-sm leading-relaxed text-text-secondary md:text-base">
          Operator-to-operator. The product is built by people who have run
          implementations, managed catalogs, and lived the daily operations of
          cannabis retail. No fluff, no vanity metrics, no shortcuts that do not
          hold up on the floor.
        </p>
      </section>

      <div>
        <Link
          href="/signup"
          className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        >
          Lead your market
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      </div>
    </article>
  );
}
