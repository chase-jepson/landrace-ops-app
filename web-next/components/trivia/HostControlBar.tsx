"use client";

import { Button } from "@/components/ui/button";

type Props = {
  code: string;
  onAdvance: () => void;
  onReveal: () => void;
  onSkip: () => void;
  onReplay: () => void;
  onPause: () => void;
  onEnd: () => void;
  musicEnabled: boolean;
  onToggleMusic: () => void;
};

export function HostControlBar(p: Props) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-border-strong bg-bg-elevated p-3">
      <Button variant="primary" size="md" onClick={p.onReveal}>
        Reveal
      </Button>
      <Button variant="primary" size="md" onClick={p.onAdvance}>
        Advance
      </Button>
      <Button variant="ghost" size="md" onClick={p.onSkip}>
        Skip
      </Button>
      <Button variant="ghost" size="md" onClick={p.onReplay}>
        Replay
      </Button>
      <Button variant="ghost" size="md" onClick={p.onPause}>
        Pause
      </Button>
      <Button variant="destructive" size="md" onClick={p.onEnd}>
        End game
      </Button>
      <label className="ml-auto inline-flex cursor-pointer items-center gap-2 rounded-[var(--radius-input)] border border-border-strong bg-bg-base px-3 py-2 text-sm text-text-secondary transition hover:border-border-active">
        <input
          type="checkbox"
          checked={p.musicEnabled}
          onChange={p.onToggleMusic}
          className="h-4 w-4 accent-mint"
        />
        Music
      </label>
    </div>
  );
}
