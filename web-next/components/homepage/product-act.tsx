"use client";

import { useEffect, useRef, type ReactElement, type ReactNode } from "react";
import styles from "./product-act.module.css";

const clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
// easeInOutQuad
const ease = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

// Upper bound for the stat column width on large screens. The live width is
// derived from the stage width each frame (viewport-relative) and JS sets it on
// every `.num`, so the CSS and the centering math share one source of truth.
const MAX_COLW = 540;

export interface ActStat {
  value: string;
  label: string;
  description: string;
}

interface ProductActProps {
  eyebrow: string;
  stats: ActStat[];
  // The act's "media" slot fades in once the numbers have parked. Provide
  // EITHER rich interactive `media` (e.g. the #355 course grid) OR a plain
  // image via imageSrc/imageAlt. media wins when both are present.
  imageSrc?: string;
  imageAlt?: string;
  media?: ReactNode;
  // Optional caption shown directly above the media slot (course grid / map),
  // on desktop + mobile. Fades in with the media.
  mediaLabel?: string;
}

/**
 * One scrollytelling "act" for the redesigned homepage.
 *
 * The DOM always contains the full content (number + label + description for
 * every stat, plus the image), so the act is accessible, SEO-visible, and is
 * exactly what renders under prefers-reduced-motion / no-JS. The scroll
 * choreography (Task B2) is layered on top later by toggling classes / inline
 * transforms; when reduced motion is on, that effect early-returns and the
 * static layout below stands. The global class names (`act`, `stage`,
 * `numhost`, `num`, `actimg`) are applied alongside the CSS-module classes so
 * B2 can query them via refs/selectors, and so the reduced-motion overrides in
 * globals.css can target them.
 */
export function ProductAct({ eyebrow, stats, imageSrc, imageAlt, media, mediaLabel }: ProductActProps): ReactElement {
  const actRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Reduced motion: leave the static accessible layout untouched.
    // (Guard for matchMedia: jsdom / SSR-ish environments may not implement it.)
    if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return;
    }

    const act = actRef.current;
    if (!act) {
      return;
    }

    const stage = act.querySelector<HTMLElement>(".stage");
    const img = act.querySelector<HTMLElement>(".actimg");
    const eyebrow = act.querySelector<HTMLElement>(".act-lbl");
    if (!stage || !img) {
      return;
    }
    // The eyebrow starts hidden and fades in alongside the first stat. (Static
    // CSS opacity is 1 for reduced-motion / no-JS; the effect takes over here.)
    if (eyebrow) {
      eyebrow.style.opacity = "0";
    }

    // Per-frame scroll choreography (ported from the approved mockup; scoped to
    // THIS act's ref so each ProductAct instance only animates its own numbers).
    // Inline style writes per frame are the documented immutability exception
    // here - direct DOM mutation is required for scroll performance.
    const frame = (): void => {
      const nums = [...act.querySelectorAll<HTMLElement>(".num")];
      const stageH = stage.offsetHeight;
      const stageW = stage.offsetWidth;

      // jsdom (and any zero-size layout) has no real geometry: bail cleanly.
      if (stageH === 0 || nums.length === 0) {
        return;
      }

      // Progress p (0..1) across the act's pinned scroll travel, measured
      // against the window (real page) rather than the mockup's fake scroll div.
      const rect = act.getBoundingClientRect();
      const total = act.offsetHeight - stageH; // scroll distance while stage is pinned
      const scrolled = clamp(-rect.top, 0, total); // how far we've scrolled into the act
      const p = total > 0 ? scrolled / total : 0;

      const N = nums.length;
      // The N number-windows play out over the first 55% of the track; the
      // numbers are fully parked and the media (course grid / map) is shown by
      // p~0.55. The remaining ~33% (until the fade at 0.88) is DWELL on that
      // final view, so the grid/map holds on screen far longer than the old
      // 80%-then-immediately-fade timing (#homepage-tuning).
      const tN = clamp(p / 0.55, 0, 1) * N; // first 55% of scroll = the N number windows; 0..N

      // Eyebrow fades in with the first stat (its entry phase is tN in [0, 0.3])
      // and then holds; the stage-opacity handoff fade carries it back out.
      if (eyebrow) {
        eyebrow.style.opacity = String(ease(clamp(tN / 0.3, 0, 1)));
      }

      // Viewport-relative column width. Wider on narrow screens (more % of a
      // small stage so descriptions are readable on mobile), capped on large
      // screens. JS owns the width (set on each .num below) so the CSS and the
      // centering math can never drift out of sync.
      const isMobile = stageW < 640;
      const colFraction = isMobile ? 0.86 : 0.55;
      const colW = Math.min(stageW * colFraction, MAX_COLW);
      // Park gutter as a fraction of stage width, not a fixed pixel value.
      const parkX = stageW * 0.04;

      // Parked geometry differs by layout:
      //  - Desktop: a vertical stack in the left gutter, beside the media (the
      //    media occupies the right 68%). Symmetric around stage center, sized
      //    within the media's height.
      //  - Mobile: the media is full-width in the BOTTOM half (see the CSS
      //    @media rule), so the numbers park as a horizontal ROW across the TOP
      //    half instead - no overlap with the grid panel below.
      const imgH = img.offsetHeight;
      const sampleN = nums[0].querySelector<HTMLElement>(".n")?.offsetHeight ?? 0;
      const sampleC = nums[0].querySelector<HTMLElement>(".c")?.offsetHeight ?? 0;
      const parkedBlockH = (sampleN + 16 + sampleC) * 0.5;
      const maxGap = (imgH - parkedBlockH) / Math.max(N - 1, 1);
      const parkGap = Math.min(stageH * 0.12, maxGap);
      const stackH = (N - 1) * parkGap + parkedBlockH;
      const parkTop0 = (stageH - stackH) / 2;

      // Mobile park-row: N evenly-spaced columns across the stage, vertically
      // centered in the top ~38% of the stage (above the bottom media panel).
      const mobileColW = stageW / N;
      const mobileRowY = stageH * 0.16;

      const centerX = (stageW - colW) / 2; // .num home left is 0

      nums.forEach((el, i) => {
        const sub = tN - i; // <0 not started, 0..1 active, >=1 parked
        const dEl = el.querySelector<HTMLElement>(".desc");
        const nEl = el.querySelector<HTMLElement>(".n");
        const cEl = el.querySelector<HTMLElement>(".c");
        if (!dEl || !nEl || !cEl) {
          return;
        }

        // JS owns the column width (viewport-relative) so CSS + centering math
        // never drift. Set before measuring groupH so wrapping reflects colW.
        el.style.width = `${colW}px`;

        // 16 = label mt-4, 20 = description mt-5 (keep in sync with the JSX margins).
        const groupH = nEl.offsetHeight + 16 + cEl.offsetHeight + 20 + dEl.offsetHeight;
        const centerTop = (stageH - groupH) / 2;

        // Parked target for this number. Desktop: vertical stack in the left
        // gutter. Mobile: a row across the top, each number scaled to fit one of
        // N columns and centered within its column.
        // The element box is colW wide, text-centered, scaled 0.5 from its
        // top-left origin -> visible content spans colW*0.5 starting at the
        // element's x. Center that span in column i.
        const parkTargetX = isMobile
          ? i * mobileColW + mobileColW / 2 - colW * 0.25
          : parkX;
        const parkTargetY = isMobile ? mobileRowY : parkTop0 + i * parkGap;

        if (sub <= 0) {
          el.style.transform = `translate(${centerX}px,${centerTop + 30}px) scale(1)`;
          el.style.opacity = "0";
          dEl.style.opacity = "0";
        } else if (sub < 1) {
          if (sub < 0.3) {
            const k = ease(sub / 0.3);
            el.style.transform = `translate(${centerX}px,${lerp(centerTop + 30, centerTop, k)}px) scale(1)`;
            el.style.opacity = String(k);
            dEl.style.opacity = String(k);
          } else if (sub < 0.55) {
            el.style.transform = `translate(${centerX}px,${centerTop}px) scale(1)`;
            el.style.opacity = "1";
            dEl.style.opacity = "1";
          } else if (sub < 0.78) {
            const k = ease((sub - 0.55) / 0.23);
            el.style.transform = `translate(${centerX}px,${centerTop}px) scale(1)`;
            el.style.opacity = "1";
            dEl.style.opacity = String(1 - k);
          } else {
            const k = ease((sub - 0.78) / 0.22);
            dEl.style.opacity = "0";
            const tx = lerp(centerX, parkTargetX, k);
            const ty = lerp(centerTop, parkTargetY, k);
            const scale = lerp(1, 0.5, k);
            el.style.transform = `translate(${tx}px,${ty}px) scale(${scale})`;
            el.style.opacity = String(lerp(1, 0.82, k));
          }
        } else {
          dEl.style.opacity = "0";
          el.style.transform = `translate(${parkTargetX}px,${parkTargetY}px) scale(0.5)`;
          el.style.opacity = "0.82";
        }
      });

      const mediaRevealed = tN >= N - 0.05;
      img.classList.toggle("on", mediaRevealed);
      // Dwell, then a quick fade at the very end of the track. The final view
      // holds from p~0.55 (numbers parked) to 0.88, then fades to 0 by 0.98 -
      // a short, late fade so the next act starts pinning right after, with
      // little dead scroll between acts (#homepage-tuning).
      const stageOpacity = p > 0.88 ? Math.max(0, 1 - (p - 0.88) / 0.1) : 1;
      stage.style.opacity = String(stageOpacity);
      // Consecutive acts overlap by -90vh (see .act + .act in the CSS) to
      // collapse dead scroll, so two full-viewport sticky stages physically
      // overlap. The INCOMING stage is already opacity:1 (its media just hasn't
      // been revealed yet), so it stacks over the OUTGOING act's still-visible,
      // interactive media (e.g. the Market Scan stage sits over the Academy
      // course grid) and - because a stage is pointer-events:auto by default -
      // silently eats every wheel + click over the grid. opacity is NOT a
      // reliable gate (the interceptor is opacity:1). The reliable signal is
      // whether THIS stage's own media is revealed: a stage is interactive only
      // while it is the presented act (media .on) OR mid-fade-out. Otherwise it
      // opts out of hit-testing so events fall through to the act on screen.
      // (#homepage-grid-clickable)
      //
      // Gate the WHOLE act (not just .stage): the -90vh overlap means the
      // incoming act's full 165vh .act box - relative-positioned, so its own
      // layer - overlaps the outgoing act's content too, and it also defaults
      // to pointer-events:auto. Setting it on .act covers .act + .stage in one
      // place, so the non-presented act is fully inert and events fall through
      // to the act actually on screen.
      const interactive = mediaRevealed || stageOpacity < 1;
      act.style.pointerEvents = interactive ? "auto" : "none";
      stage.style.pointerEvents = interactive ? "auto" : "none";
    };

    // rAF-coalesced scroll/resize handler: at most one pending frame at a time.
    let rafId = 0;
    let ticking = false;
    const onScroll = (): void => {
      if (ticking) {
        return;
      }
      ticking = true;
      rafId = window.requestAnimationFrame(() => {
        ticking = false;
        frame();
      });
    };

    frame(); // center the first number on mount
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  return (
    <div ref={actRef} className={`act ${styles.act}`}>
      <div className={`stage ${styles.stage}`}>
        <p className={`act-lbl ${styles.actLbl} text-text-primary font-semibold tracking-widest text-[clamp(1rem,2vw,1.5rem)]`}>
          {eyebrow}
        </p>

        <div className={`numhost ${styles.numhost}`}>
          {stats.map((stat) => (
            <div className={`num ${styles.num}`} key={stat.label}>
              {/* Fluid type: scales with viewport (clamp) so it reads well on a
                  phone and a desktop without breakpoints. */}
              <div className="n text-mint font-extrabold leading-none text-[clamp(3rem,9vw,6rem)]">
                {stat.value}
              </div>
              <div className="c text-text-primary font-semibold tracking-widest mt-4 text-[clamp(0.75rem,1.5vw,1rem)]">
                {stat.label}
              </div>
              <div className="desc text-text-secondary leading-relaxed mt-5 w-full text-[clamp(0.9rem,1.8vw,1.125rem)]">
                {stat.description}
              </div>
            </div>
          ))}
        </div>

        <div className={`actimg ${styles.actimg}`}>
          {/* Caption sits ABOVE the bordered media card: the border +
              rounding live on .actmedia, not this outer box, so the label is
              outside the frame. Shares the fade-in via .actimg. */}
          {mediaLabel ? (
            <p className="shrink-0 px-1 pb-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">
              {mediaLabel}
            </p>
          ) : null}
          {/* media wins (e.g. #355 course grid); else fall back to a plain
              image. The fade-in choreography targets .actimg, so either child
              fades in identically once the numbers have parked. */}
          <div className={`${styles.actmedia} rounded-[var(--radius-card)] border border-[var(--mint)]/30`}>
            {media ?? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageSrc} alt={imageAlt} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
