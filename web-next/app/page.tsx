import type { ReactElement } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getAcademyStats } from "@/lib/homepage/stats";
import { getHomepageCourses } from "@/lib/homepage/courses";
import { getScoredDispensaries, HOMEPAGE_MAP_VIEW } from "@/lib/homepage/scored-dispensaries";
import { SCAN_STATS } from "@/lib/homepage/scan-stats";
import { ProductAct, type ActStat } from "@/components/homepage/product-act";
import { CourseGrid } from "@/components/homepage/course-grid";
import { HomepageMapEmbed } from "@/components/homepage/homepage-map-embed";
import { DockCta } from "@/components/homepage/dock-cta";
import { ScrollCue } from "@/components/homepage/scroll-cue";

// Dynamic so AppShell sees the per-request session cookie. With force-static
// the home page was rendered at build time with no cookies, so AppShell
// always rendered the signed-out chrome (Sign-in button instead of the
// user menu) until the next deploy.
export const dynamic = "force-dynamic";

// Shared mint-pill CTA styling, lifted from the old ProductCard primary button.
const CTA_PILL =
  "inline-flex items-center gap-2 rounded-[var(--radius-pill)] bg-mint px-5 py-2.5 text-sm font-bold text-bg-base shadow-[var(--shadow-button)] transition hover:bg-mint/90";

export default async function HomePage(): Promise<ReactElement> {
  const [academy, courseGroups, scoredDots] = await Promise.all([
    getAcademyStats(),
    getHomepageCourses(),
    getScoredDispensaries(),
  ]);

  const academyStats: ActStat[] = [
    {
      value: String(academy.courses),
      label: "COURSES",
      description:
        "Expert-level cannabis retail education for dispensary operators, with specialized courses across buying, loyalty, eCommerce, and retail strategy, each culminating in a shareable certification.",
    },
    {
      value: String(academy.lessons),
      label: "LESSONS",
      description:
        "Every lesson delivers key takeaways and practical workbooks, with section quizzes that validate real operational knowledge.",
    },
    {
      value: String(academy.videoHours),
      label: "HOURS",
      description:
        "In-depth training videos covering the operational, analytical, and strategic decisions behind high-performing dispensaries.",
    },
  ];

  const scanStats: ActStat[] = [
    {
      value: String(SCAN_STATS.dimensions),
      label: "SCORED DIMENSIONS",
      description: `Your menu analyzed across ${SCAN_STATS.dimensions} retail dimensions that shape customer experience, competitive positioning, and dispensary choice.`,
    },
    {
      value: String(SCAN_STATS.nearestCompetitors),
      label: "NEAREST COMPETITORS",
      description: `Your store ranked against the ${SCAN_STATS.nearestCompetitors} nearest dispensaries competing for the same traffic, baskets, market share, and loyalty.`,
    },
    {
      value: String(SCAN_STATS.actionPlans),
      label: "ACTION PLAN",
      description:
        "One prioritized action plan that identifies the highest-impact changes for improving competitive position and menu performance.",
    },
  ];

  return (
    <main className="-my-4 flex flex-col pb-16">
      <DockCta href="/signup" label="Lead your market" />

      {/* Hero: borderless, full-height, content centered. Gradient is green in
          the top-right and fades to the page background at the bottom, so it
          dissolves as the user scrolls into the first act. */}
      <section className="relative flex min-h-[calc(100svh-3.5rem)] flex-col items-center justify-center overflow-hidden text-center">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(120%_90%_at_85%_0%,var(--mint-soft),transparent_55%)]"
        />
        <div className="flex flex-col items-center gap-6 px-6">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Landrace Ops
          </p>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.1] tracking-tight text-text-primary md:text-5xl">
            For operators who play to win.
          </h1>
          <p className="max-w-2xl text-base text-text-secondary md:text-lg">
            Turn your staff into cannabis retail experts, and pressure-test your menu against your nearest competition.
          </p>
          {/* #345: /signup is the free-account gate entry. */}
          <Link href="/signup" className={`${CTA_PILL} self-center`}>
            Lead your market
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
        <ScrollCue />
      </section>

      {/* Operations Academy act - interactive course grid (#355) */}
      <ProductAct
        eyebrow="OPERATIONS ACADEMY"
        media={<CourseGrid groups={courseGroups} />}
        mediaLabel="Explore the course catalog"
        stats={academyStats}
      />

      {/* Market Scan act - locked interactive dispensary map (#356) */}
      <ProductAct
        eyebrow="MARKET SCAN"
        media={
          <HomepageMapEmbed
            dots={scoredDots}
            center={HOMEPAGE_MAP_VIEW.center}
            zoom={HOMEPAGE_MAP_VIEW.zoom}
          />
        }
        mediaLabel="Scored dispensaries near you"
        stats={scanStats}
      />

      {/* Closing CTA band */}
      <section className="rounded-[var(--radius-card)] border border-border bg-gradient-to-br from-mint/10 to-bg-base">
        <div className="flex flex-col items-center gap-5 px-8 py-16 text-center md:px-12 md:py-20">
          <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
            Landrace Ops
          </p>
          <h2 className="max-w-2xl text-2xl font-semibold tracking-tight text-text-primary md:text-4xl">
            Develop the operational edge to compete.
          </h2>
          <p className="max-w-xl text-base text-text-secondary md:text-lg">
            Create your account and start building a smarter, sharper, more competitive dispensary operation.
          </p>
          {/* #345: /signup is the free-account gate entry. */}
          <Link href="/signup" className={CTA_PILL}>
            Lead your market
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </div>
      </section>
      {/* Footer is now mounted site-wide in AppShell (#349), so the homepage no
          longer renders its own. The ~10px gap to the footer separator is
          handled by the shared layout's main padding. */}
    </main>
  );
}
