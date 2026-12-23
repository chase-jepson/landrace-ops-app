import type { Metadata } from "next";
import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight, Sparkles, Users } from "lucide-react";
import { createServerClient } from "@/lib/supabase-server";
import { Card } from "@/components/ui/card";
import { JoinByCodeForm } from "@/components/trivia/JoinByCodeForm";
import { requireFeature } from "@/lib/auth/require-feature";

export const metadata: Metadata = {
  title: "Landrace Trivia",
  description:
    "Live multiplayer trivia for cannabis retail teams. Host on a TV, players answer on phones. Two games: Cannabis Knowledge and Retail Operations.",
  robots: { index: true, follow: true },
};

// Public route: we render for anonymous viewers too. The auth check only
// decides whether the host CTA goes straight to /trivia/host/new or bounces
// through /signin?next=/trivia/host/new (#345 next-param pattern).
export const dynamic = "force-dynamic";

export default async function TriviaLandingPage(): Promise<ReactElement> {
  await requireFeature("trivia_enabled");
  const supabase = await createServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isSignedIn = Boolean(user);

  const hostHref = isSignedIn
    ? "/trivia/host/new"
    : "/signin?next=%2Ftrivia%2Fhost%2Fnew";
  const hostLabel = isSignedIn ? "Host a game" : "Sign in to host";

  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-10 px-6 py-10">
      <header className="flex flex-col gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Landrace Trivia
        </p>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight text-text-primary md:text-5xl">
          Trivia for your team.
        </h1>
        <p className="text-base leading-relaxed text-text-secondary md:text-lg">
          Live multiplayer trivia built for cannabis retail teams. Host on a TV
          or projector, players answer from their phones, scores update in real
          time. Run it as a sales meeting opener, a training reinforcement, or a
          Friday afternoon win.
        </p>
        <p className="text-base leading-relaxed text-text-secondary md:text-lg">
          Two games to choose from.{" "}
          <span className="font-semibold text-text-primary">
            Cannabis Knowledge
          </span>{" "}
          drills the plant, products, terpenes, and customer language your
          floor team needs to sound credible. {" "}
          <span className="font-semibold text-text-primary">
            Retail Operations
          </span>{" "}
          tests P&amp;L instincts, 280E, KPI literacy, audit prep, and loyalty
          economics, for managers and leadership who own the numbers.
        </p>
      </header>

      <hr className="border-border" />

      <section
        className="grid grid-cols-1 gap-5 md:grid-cols-2"
        aria-label="Trivia actions"
      >
        <Card className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-mint" aria-hidden />
            <h2 className="text-lg font-semibold text-text-primary">
              Host a game
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-text-secondary">
            Create a room, pick a game, and share the code with your team. The
            host view is built for a big screen.
          </p>
          <Link
            href={hostHref}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
          >
            {hostLabel}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </Card>

        <Card className="flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-mint" aria-hidden />
            <h2 className="text-lg font-semibold text-text-primary">
              Join a room
            </h2>
          </div>
          <p className="text-sm leading-relaxed text-text-secondary">
            Got a code from your host? Enter it below to drop into the lobby.
          </p>
          <JoinByCodeForm />
        </Card>
      </section>
    </article>
  );
}
