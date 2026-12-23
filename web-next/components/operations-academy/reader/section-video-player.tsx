"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import { Play, Pause, Volume2, VolumeX, Captions, Maximize, Minimize, Gauge } from "lucide-react";
import { cn } from "@/lib/cn";

// Issue #23: variable playback speed. Standard LMS feature - operators
// running a long course on a known topic want to skim at 1.5x or 2x.
// Cycling through 1 -> 1.25 -> 1.5 -> 2 -> back to 1 matches what
// YouTube and Vimeo ship and stays cheap to render in a single button.
const PLAYBACK_RATES = [1, 1.25, 1.5, 2] as const;
type PlaybackRate = (typeof PLAYBACK_RATES)[number];

// Cross-browser fullscreen API. Safari (iOS + macOS) only ships the
// webkit-prefixed names through 2026; Chrome/Firefox/Edge use the
// unprefixed standard.
interface FullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void>;
}
interface FullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void>;
}
// iOS-only video fullscreen API. The standard requestFullscreen() is a no-op
// on iPhone Safari/Chrome (both run WebKit); only video.webkitEnterFullscreen()
// triggers the native iOS player. iPad Safari supports the standard API since
// iPadOS 15, but adding the iOS-only path as a fallback is harmless there.
interface IOSVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
}

// Probe whether the platform allows programmatic video volume writes. iOS
// Safari/WebKit blocks `video.volume = ...` (the property accepts the
// assignment but reads back unchanged). Every iOS browser inherits this
// limit because Apple requires WebKit. Desktop + Android Chrome have no
// such block, so we feature-detect at runtime against the actual video
// element rather than sniffing user-agent strings (which fail on devtools
// emulation and on browsers Apple doesn't ship).
function probeVolumeWritable(video: HTMLVideoElement | null): boolean {
  if (!video) return true; // optimistic until we can probe
  try {
    const baseline = video.volume;
    const probe = baseline >= 0.5 ? 0.4 : 0.6;
    video.volume = probe;
    const readback = video.volume;
    video.volume = baseline; // restore
    // Tolerate float rounding; iOS sticks at 1 (or whatever the system set).
    return Math.abs(readback - probe) < 0.01;
  } catch {
    return false;
  }
}

interface SectionVideoPlayerProps {
  videoUrl: string;
  captionsUrl: string;
  posterUrl: string;
  onEnded: () => void;
}

const SCRUB_TOLERANCE_S = 1.5;

export function SectionVideoPlayer({
  videoUrl,
  captionsUrl,
  posterUrl,
  onEnded
}: SectionVideoPlayerProps): ReactElement {
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastValidTimeRef = useRef<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [captionsOn, setCaptionsOn] = useState(true);
  const [remainingS, setRemainingS] = useState<number | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [playbackRate, setPlaybackRate] = useState<PlaybackRate>(1);
  // Resolved client-side after the video element mounts. The volume probe
  // gates the volume UI - we only show it if writes actually take effect.
  // Default true (assume capable) so SSR matches the desktop case; we
  // re-evaluate on mount and on first 'loadedmetadata' (some browsers
  // ignore volume writes until metadata is parsed).
  const [volumeWritable, setVolumeWritable] = useState(true);
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const reprobe = () => setVolumeWritable(probeVolumeWritable(v));
    reprobe();
    v.addEventListener("loadedmetadata", reprobe);
    return () => v.removeEventListener("loadedmetadata", reprobe);
  }, []);

  // Apply caption track mode whenever captionsOn flips OR the textTrack
  // appears (the <track> loads asynchronously after the video element
  // mounts; the first effect run can fire before textTracks[0] exists,
  // so we listen for the addtrack event as a fallback).
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const apply = () => {
      const track = v.textTracks[0];
      if (track) track.mode = captionsOn ? "showing" : "hidden";
    };
    apply();
    const onAddTrack = () => apply();
    v.textTracks.addEventListener?.("addtrack", onAddTrack);
    return () => v.textTracks.removeEventListener?.("addtrack", onAddTrack);
  }, [captionsOn]);

  const handleTimeUpdate = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.currentTime > lastValidTimeRef.current + SCRUB_TOLERANCE_S) {
      v.currentTime = lastValidTimeRef.current;
      console.warn("[SectionVideoPlayer] forward seek blocked");
      return;
    }
    lastValidTimeRef.current = v.currentTime;
    if (Number.isFinite(v.duration)) {
      setRemainingS(Math.max(0, Math.ceil(v.duration - v.currentTime)));
    }
  }, []);

  const handleEnded = useCallback(() => {
    setIsPlaying(false);
    setHasEnded(true);
    onEnded();
  }, [onEnded]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
    setHasEnded(false);
  }, []);

  const toggleMute = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setIsMuted(v.muted);
  }, []);

  const handleVolumeChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const v = videoRef.current;
    if (!v) return;
    const next = parseFloat(e.target.value);
    v.volume = next;
    setVolume(next);
    // Slide-up from zero auto-unmutes; sliding to zero auto-mutes.
    if (next > 0 && v.muted) {
      v.muted = false;
      setIsMuted(false);
    } else if (next === 0 && !v.muted) {
      v.muted = true;
      setIsMuted(true);
    }
  }, []);

  const toggleCaptions = useCallback(() => {
    setCaptionsOn((prev) => !prev);
  }, []);

  // Issue #23: cycle through PLAYBACK_RATES. The handler writes
  // video.playbackRate directly so the change takes effect mid-stream;
  // the state mirror drives the button label.
  const cyclePlaybackRate = useCallback(() => {
    const v = videoRef.current;
    setPlaybackRate((prev) => {
      const idx = PLAYBACK_RATES.indexOf(prev);
      const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
      if (v) v.playbackRate = next;
      return next;
    });
  }, []);

  // Restore the rate after sources reload / metadata re-parses. Some
  // browsers reset playbackRate back to 1 on source change.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const apply = () => {
      v.playbackRate = playbackRate;
    };
    v.addEventListener("loadedmetadata", apply);
    return () => v.removeEventListener("loadedmetadata", apply);
  }, [playbackRate]);

  const toggleFullscreen = useCallback(() => {
    const video = videoRef.current as IOSVideoElement | null;
    const el = containerRef.current as FullscreenElement | null;
    const doc = document as FullscreenDocument;

    // iOS path — Element.requestFullscreen() is a no-op on iPhone WebKit
    // (every iOS browser uses WebKit, including Chrome/Firefox/Edge).
    // The only working fullscreen API on iPhone is the per-video
    // webkitEnterFullscreen/webkitExitFullscreen pair, which presents
    // Apple's native player UI. CC + volume in that mode use the system
    // controls, not ours.
    if (video?.webkitEnterFullscreen && !el?.requestFullscreen) {
      if (video.webkitDisplayingFullscreen) video.webkitExitFullscreen?.();
      else video.webkitEnterFullscreen();
      return;
    }

    // Standard path (Chrome/Firefox/Edge desktop, iPad Safari).
    const inFs = !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
    if (!el) return;
    if (inFs) {
      const exit = doc.exitFullscreen?.bind(doc) ?? doc.webkitExitFullscreen?.bind(doc);
      void exit?.();
    } else {
      const enter =
        el.requestFullscreen?.bind(el) ?? el.webkitRequestFullscreen?.bind(el);
      void enter?.();
    }
  }, []);

  // Sync local state with browser fullscreen state — user can press Esc
  // (or the iOS gesture) to exit at any time, bypassing our toggle.
  // Listens for both the standard event and the iOS-specific
  // webkitbeginfullscreen/webkitendfullscreen events on the video element.
  useEffect(() => {
    const video = videoRef.current as IOSVideoElement | null;
    const onDocChange = () => {
      const doc = document as FullscreenDocument;
      setIsFullscreen(!!(doc.fullscreenElement ?? doc.webkitFullscreenElement));
    };
    const onIosBegin = () => setIsFullscreen(true);
    const onIosEnd = () => setIsFullscreen(false);
    document.addEventListener("fullscreenchange", onDocChange);
    document.addEventListener("webkitfullscreenchange", onDocChange);
    video?.addEventListener("webkitbeginfullscreen", onIosBegin);
    video?.addEventListener("webkitendfullscreen", onIosEnd);
    return () => {
      document.removeEventListener("fullscreenchange", onDocChange);
      document.removeEventListener("webkitfullscreenchange", onDocChange);
      video?.removeEventListener("webkitbeginfullscreen", onIosBegin);
      video?.removeEventListener("webkitendfullscreen", onIosEnd);
    };
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent) => e.preventDefault(), []);
  // Phase 3.6 a11y H-5 (P3.1): the video has controls={false} (custom UI),
  // so without this handler keyboard users can't operate the player from
  // within the video region. We block the scrub keys (anti-skip) and bind
  // the standard player shortcuts:
  //   Space / k -> play/pause
  //   m         -> mute toggle
  //   c         -> captions toggle
  //   f         -> fullscreen toggle
  // Native <video> handles Space when controls=true; with controls=false
  // we have to do it ourselves. Stops at the video element so the bindings
  // don't compete with page-level scroll-on-Space.
  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (["ArrowRight", "ArrowLeft", "j", "l"].includes(e.key)) {
        e.preventDefault();
        return;
      }
      if (e.key === " " || e.key === "k" || e.key === "K") {
        e.preventDefault();
        togglePlay();
        return;
      }
      if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
        return;
      }
      if (e.key === "c" || e.key === "C") {
        e.preventDefault();
        toggleCaptions();
        return;
      }
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        toggleFullscreen();
        return;
      }
    },
    [togglePlay, toggleMute, toggleCaptions, toggleFullscreen]
  );

  // Phase 3.6 a11y H-4 (P3.1): surface video load failures so the user
  // isn't left staring at a black box. <video onError> fires for network
  // errors, missing source, decode failures, etc.
  const [loadError, setLoadError] = useState<string | null>(null);
  const handleError = useCallback(() => {
    setLoadError("Video failed to load. Try refreshing the page.");
  }, []);

  return (
    <div
      ref={containerRef}
      // Phase 3.6 a11y H-5 (P3.1): the container is the keyboard target
      // for the player shortcuts (Space/M/C/F). tabIndex=0 puts it in tab
      // order; the focus-visible outline makes the focused state legible.
      tabIndex={0}
      onKeyDown={onKeyDown}
      role="region"
      aria-label="Video player"
      className={cn(
        "overflow-hidden border border-border bg-black",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow",
        // In fullscreen the container becomes the viewport; flex column lets
        // the video grow and the controls hug the bottom. Out of fullscreen
        // we keep the original rounded-card shape.
        isFullscreen
          ? "flex h-screen w-screen flex-col"
          : "rounded-[var(--radius-card)]"
      )}
    >
      {/* Video frame + center play overlay. The overlay button is the
          primary call-to-action when nothing is playing - especially on
          phones in landscape, where the bottom controls strip sits below
          the visible viewport on first paint. Visible whenever the video
          is paused (initial state + every pause) and disappears the
          instant playback starts. Tap-to-toggle on the underlying <video>
          is preserved, so users who already know that gesture can ignore
          the button. */}
      <div
        className={cn(
          "relative",
          isFullscreen ? "flex min-h-0 flex-1 items-center justify-center" : ""
        )}
      >
        <video
          ref={videoRef}
          src={videoUrl}
          poster={posterUrl}
          controls={false}
          playsInline
          className={cn(
            "block",
            // Aspect-video is ideal in the page flow. In fullscreen we let it
            // fill the available space (above the controls strip) instead.
            isFullscreen
              ? "min-h-0 w-full flex-1 object-contain"
              : "aspect-video w-full"
          )}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onError={handleError}
          onContextMenu={onContextMenu}
          // Keyboard shortcuts are bound on the container (parent <div>);
          // see onKeyDown there. Keeping the binding off the <video> element
          // avoids double-handling when focus lands on the inner element.
          onClick={togglePlay}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
        >
          <track kind="captions" src={captionsUrl} srcLang="en" label="English" default />
        </video>

        {!isPlaying && (
          <button
            type="button"
            onClick={togglePlay}
            aria-label="Play"
            className={cn(
              // absolute + inset-0 + m-auto + fixed h/w => self-centers in
              // the relative wrapper at every breakpoint
              "absolute inset-0 m-auto inline-flex h-20 w-20 items-center justify-center rounded-full",
              // Soft black backdrop with a mint ring + drop shadow. Hover
              // grows the ring + scales slightly so the affordance feels
              // alive without being noisy.
              "bg-black/55 text-mint ring-2 ring-mint/70 backdrop-blur-sm",
              "shadow-[0_8px_24px_rgba(0,0,0,0.5)] transition",
              "hover:bg-black/70 hover:ring-mint hover:scale-105",
              "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-mint-glow"
            )}
          >
            <Play
              className="h-9 w-9 translate-x-[2px] fill-current"
              strokeWidth={1.5}
              aria-hidden
            />
          </button>
        )}
      </div>

      {/* Controls strip
          - 44x44 tap targets on mobile (h-11 w-11), 36x36 on desktop (md:h-9 md:w-9)
            so we hit the WCAG 2.5.5 AAA recommendation on touch devices
            without making the desktop UI feel oversized
          - Volume controls are gated by a runtime probe against the actual
            video element (probeVolumeWritable). Hidden only on platforms
            where `video.volume = ...` writes silently fail - which is
            iOS WebKit, period. Desktop + Android show the slider.
          - Time remaining is reserved with min-w + whitespace-nowrap so the
            row doesn't reflow once playback starts and the text appears */}
      <div className="flex flex-wrap items-center gap-2 border-t border-border bg-bg-elevated px-3 py-3 md:flex-nowrap md:gap-3 md:px-4">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-mint text-bg-base transition hover:bg-mint/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow md:h-9 md:w-9"
        >
          {isPlaying ? <Pause className="h-4 w-4" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
        </button>

        {volumeWritable && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={isMuted ? "Unmute" : "Mute"}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-bg-base text-text-primary transition hover:border-border-active md:h-9 md:w-9"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="h-4 w-4" aria-hidden />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={isMuted ? 0 : volume}
              onChange={handleVolumeChange}
              aria-label="Volume"
              className="hidden h-1.5 w-20 cursor-pointer appearance-none rounded-full bg-border accent-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow md:block [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-mint"
            />
          </div>
        )}

        <button
          type="button"
          onClick={toggleCaptions}
          aria-pressed={captionsOn}
          aria-label="Toggle captions"
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium uppercase tracking-wider transition md:h-9",
            captionsOn
              ? "border-mint bg-mint/10 text-mint"
              : "border-border bg-bg-base text-text-muted hover:border-border-active"
          )}
        >
          <Captions className="h-3.5 w-3.5" aria-hidden />
          CC
        </button>

        {/* Issue #23: variable playback speed. Mirrors the CC pill so the
            two text-y controls sit together. Highlighted (mint) at anything
            above 1x so a glance at the strip tells you you're not at
            normal speed. tabular-nums keeps the label width steady as the
            rate cycles. */}
        <button
          type="button"
          onClick={cyclePlaybackRate}
          aria-label={`Playback speed: ${playbackRate}x. Click to change.`}
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-medium uppercase tracking-wider tabular-nums transition md:h-9",
            playbackRate !== 1
              ? "border-mint bg-mint/10 text-mint"
              : "border-border bg-bg-base text-text-muted hover:border-border-active"
          )}
        >
          <Gauge className="h-3.5 w-3.5" aria-hidden />
          {formatPlaybackRate(playbackRate)}
        </button>

        {/* Time-remaining is hidden on the smallest screens (the row already
            wraps to two lines on iPhone widths and the counter just took up
            three lines of vertical space). Visible from sm+ where there's
            room. min-w prevents the layout from shifting once playback
            begins and the counter appears. */}
        <span
          className="ml-auto hidden min-w-[120px] whitespace-nowrap text-right text-xs uppercase tracking-wider text-text-muted tabular-nums sm:inline"
          aria-live="off"
        >
          {remainingS === null ? "" : `Time remaining: ${formatRemaining(remainingS)}`}
        </span>

        <button
          type="button"
          onClick={toggleFullscreen}
          aria-label={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
          aria-pressed={isFullscreen}
          className="ml-auto inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-bg-base text-text-primary transition hover:border-border-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint-glow sm:ml-0 md:h-9 md:w-9"
        >
          {isFullscreen ? (
            <Minimize className="h-4 w-4" aria-hidden />
          ) : (
            <Maximize className="h-4 w-4" aria-hidden />
          )}
        </button>
      </div>

      {/* Phase 3.6 a11y H-4 (P3.1): user-visible failure message + alert
          live-region for screen readers. Only renders when the underlying
          <video onError> fires (network error, missing source, decode
          failure). */}
      {loadError && (
        <div
          role="alert"
          className="border-t border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive md:px-4"
        >
          {loadError}
        </div>
      )}

      {/* Plan 33-A11y M-18: announce when playback reaches the end so a
          screen-reader user gets the same "you're done" cue as sighted users. */}
      <div role="status" aria-live="polite" className="sr-only">
        {hasEnded ? "Section complete. Press Next to continue." : ""}
      </div>
    </div>
  );
}

function formatRemaining(s: number): string {
  const mm = String(Math.floor(s / 60));
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

// "1x", "1.25x", "1.5x", "2x" - keep it tight so the pill stays narrow
// on the mobile controls strip. Lowercase "x" matches how YouTube renders
// it; uppercase "X" looks shouty in this size.
function formatPlaybackRate(r: number): string {
  return `${r}x`;
}
