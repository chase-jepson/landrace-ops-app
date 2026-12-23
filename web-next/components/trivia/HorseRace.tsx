"use client";

import type { TeamSnapshot } from "@/lib/trivia/realtime";

const MAX_SCORE = 2800;

type Props = {
  teams: TeamSnapshot[];
};

export function HorseRace({ teams }: Props) {
  if (teams.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {teams.map((t) => {
        const pct = Math.min(100, Math.round(((t.score ?? 0) / MAX_SCORE) * 100));
        return (
          <div
            key={t.id}
            className="grid grid-cols-[1fr_auto] items-center gap-3"
          >
            <div className="relative h-12 overflow-hidden rounded-[var(--radius-input)] border border-border-strong bg-bg-elevated">
              <div
                className="absolute inset-y-0 left-0 bg-mint-dim transition-[width] duration-500 ease-out"
                style={{ width: `${pct}%` }}
                aria-hidden="true"
              />
              <span
                className="absolute top-1/2 flex h-9 w-9 -translate-y-1/2 -translate-x-1/2 items-center justify-center rounded-full border border-mint-glow bg-bg-base text-lg shadow-[var(--shadow-button)] transition-[left] duration-500 ease-out"
                style={{ left: `calc(${pct}% )` }}
                aria-hidden="true"
              >
                {t.avatar}
              </span>
            </div>
            <div className="flex min-w-[8rem] flex-col items-end leading-tight">
              <span className="text-sm font-medium text-text-primary">
                {t.name}
              </span>
              <span className="font-mono text-base font-bold text-mint">
                {t.score ?? 0}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
