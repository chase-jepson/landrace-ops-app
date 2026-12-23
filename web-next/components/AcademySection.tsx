"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Link } from "@/components/ui/link";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";

export interface AcademyArticle {
  slug: string;
  title: string;
  description: string;
}

interface AcademySectionProps {
  title: string;
  articles: AcademyArticle[];
}

// Plan 29-14 v4: no partial-card peek at the right edge.
// We measure the container width, compute how many full cards fit, then
// size each card to fill that space exactly. The scroller is clipped, and
// the `>` arrow advances one card at a time.
const CARD_GAP = 16;
const MIN_CARD_WIDTH = 220;

export function AcademySection({
  title,
  articles
}: AcademySectionProps): ReactElement | null {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [cardWidth, setCardWidth] = useState<number>(240);
  const [visibleCards, setVisibleCards] = useState<number>(5);

  // Measure container and derive card width so N cards fit exactly.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const containerWidth = el.clientWidth;
      if (containerWidth <= 0) return;
      // Compute max cards that fit at min-width, then split remaining space.
      const maxCards = Math.max(
        1,
        Math.floor((containerWidth + CARD_GAP) / (MIN_CARD_WIDTH + CARD_GAP))
      );
      const cards = Math.min(maxCards, articles.length);
      const width = Math.floor(
        (containerWidth - CARD_GAP * (cards - 1)) / cards
      );
      setCardWidth(width);
      setVisibleCards(cards);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [articles.length]);

  const scroll = useCallback(
    (delta: number) => {
      const el = scrollerRef.current;
      if (!el) return;
      el.scrollBy({ left: delta, behavior: "smooth" });
    },
    []
  );

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const update = () => {
      setCanScrollLeft(el.scrollLeft > 0);
      setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    return () => el.removeEventListener("scroll", update);
  }, [cardWidth, articles.length]);

  if (articles.length === 0) return null;

  const overflows = articles.length > visibleCards;
  const scrollAmount = cardWidth + CARD_GAP;

  // Phase 3.6 a11y H-14 (P3.6): the scroller itself is now a keyboard
  // target. Tab onto the rail, Left/Right arrows scroll one card width
  // at a time. Cards remain individually tabbable so screen-reader users
  // can still walk through every entry; the rail-level binding gives
  // sighted keyboard users a faster way to skim past a long row.
  const onScrollerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      scroll(scrollAmount);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      scroll(-scrollAmount);
    }
  };

  return (
    <section className="space-y-3" ref={containerRef}>
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-text-primary">{title}</h2>
        {overflows ? (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!canScrollLeft}
              aria-label={`Scroll ${title} left`}
              onClick={() => scroll(-scrollAmount)}
              className="h-8 w-8 cursor-pointer p-0"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={!canScrollRight}
              aria-label={`Scroll ${title} right`}
              onClick={() => scroll(scrollAmount)}
              className="h-8 w-8 cursor-pointer p-0"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
      </div>
      <div
        ref={scrollerRef}
        tabIndex={overflows ? 0 : -1}
        role={overflows ? "region" : undefined}
        aria-label={overflows ? `${title}, scrollable` : undefined}
        onKeyDown={overflows ? onScrollerKeyDown : undefined}
        className={cn(
          "flex gap-4 scroll-smooth",
          // overflow-x-auto enables horizontal scroll; y-clip keeps vertical
          // rogue content contained. Focus rings live on the Card itself
          // via ring utilities (drawn inside border-box) so they don't get
          // clipped by this scroller.
          "overflow-x-auto overflow-y-clip",
          "snap-x snap-mandatory",
          "[scrollbar-width:none] [-ms-overflow-style:none]",
          "[&::-webkit-scrollbar]:hidden",
          // Visible focus indicator for keyboard users; matches the mint
          // focus-ring used elsewhere. Inset so it doesn't get clipped by
          // overflow-x-auto.
          overflows && "rounded-[var(--radius-card)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow"
        )}
      >
        {articles.map((a) => (
          <Link
            key={a.slug}
            href={`/operations-academy/reference-library/${a.slug}`}
            variant="default"
            // Suppress both the browser-default outline (which flashed
            // white on focus) and the Link primitive's default outline.
            // The focus ring lives on the inner Card via ring-inset so
            // it can't be clipped by the scroller's overflow-x.
            className="group block shrink-0 snap-start outline-none focus:outline-none focus-visible:outline-none"
            style={{ width: cardWidth }}
          >
            <Card
              variant="hover"
              className="flex h-full min-h-[172px] flex-col gap-2 p-5 ring-inset ring-mint-glow group-focus-visible:ring-2"
            >
              <h3 className="text-sm font-semibold leading-snug text-text-primary group-hover:text-mint">
                {a.title}
              </h3>
              {a.description ? (
                <p className="line-clamp-5 text-xs leading-relaxed text-text-secondary">
                  {a.description}
                </p>
              ) : null}
            </Card>
          </Link>
        ))}
      </div>
    </section>
  );
}
