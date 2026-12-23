"use client";

import { useEffect, useState, type ReactElement } from "react";
import { ChevronDown } from "lucide-react";

/**
 * Down-arrow scroll cue at the bottom of the hero. Clicking jumps to the first
 * scrollytelling act positioned so its first stat is in its "hold" phase, with
 * the description fully faded in.
 *
 * The B2 choreography maps act-scroll-progress p (0..1) -> tN = (p / 0.8) * N.
 * Stat 0 holds (description fully visible) while tN is in [0.30, 0.55]. We aim
 * for the middle of that window so the description has fully arrived: with the
 * default N = 3, mid-hold is tN = 0.42 -> p = 0.42 / 3 * 0.8 = 0.112. The scroll
 * target is the act's offsetTop plus p * (act scroll travel). HOLD_PROGRESS is
 * N-independent because tN's hold window does not depend on N.
 */
const HOLD_PROGRESS = (0.42 / 3) * 0.8;

export function ScrollCue(): ReactElement {
  // Hide the cue once the user has scrolled past the hero, so it does not
  // linger over the acts.
  const [visible, setVisible] = useState<boolean>(true);

  useEffect(() => {
    let rafId = 0;
    let ticking = false;
    const check = (): void => {
      setVisible(window.scrollY < window.innerHeight * 0.4);
      ticking = false;
    };
    const onScroll = (): void => {
      if (ticking) {
        return;
      }
      ticking = true;
      rafId = window.requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  const jumpToFirstAct = (): void => {
    const act = document.querySelector<HTMLElement>(".act");
    const stage = act?.querySelector<HTMLElement>(".stage");
    if (!act || !stage) {
      return;
    }
    const travel = act.offsetHeight - stage.offsetHeight;
    const target = act.offsetTop + travel * HOLD_PROGRESS;
    window.scrollTo({ top: target, behavior: "smooth" });
  };

  return (
    <button
      type="button"
      onClick={jumpToFirstAct}
      aria-label="Scroll to courses"
      className={[
        "absolute bottom-8 left-1/2 -translate-x-1/2",
        "flex h-10 w-10 items-center justify-center rounded-full",
        "border border-border text-text-secondary",
        "transition hover:border-mint/50 hover:text-mint",
        "motion-safe:animate-bounce",
        visible ? "opacity-100" : "pointer-events-none opacity-0",
      ].join(" ")}
    >
      <ChevronDown className="h-5 w-5" aria-hidden />
    </button>
  );
}
