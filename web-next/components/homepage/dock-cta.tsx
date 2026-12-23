"use client";

import { useState, useEffect, type ReactElement } from "react";
import Link from "next/link";

export interface DockCtaProps {
  href: string;
  label: string;
}

/**
 * Persistent dock CTA - docks to the top-right of the viewport once the user
 * scrolls past the hero (~80% of viewport height). Uses rAF-coalesced scroll
 * listener so it never queues more than one frame. Visibility is pure
 * opacity/translate so reduced motion remains unobtrusive (CSS transition only;
 * no layout shift either way).
 *
 * // TODO(#345): route through free-account gate
 */
export function DockCta({ href, label }: DockCtaProps): ReactElement {
  const [visible, setVisible] = useState<boolean>(false);

  useEffect(() => {
    const threshold = window.innerHeight * 0.8;
    let rafId = 0;
    let ticking = false;

    const check = (): void => {
      setVisible(window.scrollY > threshold);
      ticking = false;
    };

    const onScroll = (): void => {
      if (ticking) {
        return;
      }
      ticking = true;
      rafId = window.requestAnimationFrame(check);
    };

    // Run once on mount in case the page loads mid-scroll.
    check();
    window.addEventListener("scroll", onScroll, { passive: true });

    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    // Span the 56px (h-14) topbar height and center the pill vertically so it
    // lines up with the topbar's own controls instead of floating high.
    <div className="fixed top-0 right-4 z-40 flex h-14 items-center">
      <Link
        href={href}
        className={[
          "bg-mint text-bg-base font-bold rounded-[var(--radius-pill)]",
          "px-4 py-2 text-sm shadow-[var(--shadow-button)]",
          "transition-[opacity,transform] duration-200 motion-reduce:transition-none",
          "inline-block",
          visible
            ? "opacity-100 translate-y-0"
            : "opacity-0 -translate-y-2 pointer-events-none",
        ].join(" ")}
      >
        {label}
      </Link>
    </div>
  );
}
