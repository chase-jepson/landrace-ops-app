"use client";

import { useState } from "react";

const LETTERS = ["A", "B", "C", "D"];

type Props = {
  code: string;
  sessionToken: string;
  teamName: string;
  teamAvatar: string;
  captainName: string;
  ordinal: number;
  timerSecondsLeft: number;
};

export function TeammatePhoneView(props: Props) {
  const [suggested, setSuggested] = useState<number | null>(null);

  async function suggest(idx: number) {
    setSuggested(idx);
    const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
    await fetch(`${apiBase}/api/trivia/rooms/${props.code}/suggest`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Anon-Session-Token": props.sessionToken,
      },
      body: JSON.stringify({ chosen_index: idx }),
    });
  }

  return (
    <div className="flex min-h-[100dvh] flex-col items-stretch gap-6 p-4">
      <header className="flex flex-col items-center gap-1 text-center">
        <span className="text-6xl" aria-hidden="true">
          {props.teamAvatar}
        </span>
        <span className="text-xl font-semibold text-text-primary">
          {props.teamName}
        </span>
        <span className="text-xs text-text-secondary">
          Captain: {props.captainName}
        </span>
      </header>

      <p className="text-center text-sm text-text-muted">
        Look at the big screen. Tap to suggest:
      </p>

      <div className="grid grid-cols-2 gap-3">
        {LETTERS.map((l, i) => {
          const selectedClass =
            suggested === i
              ? "border-mint-glow bg-mint-soft text-mint shadow-[0_0_0_3px_var(--mint-dim)]"
              : "border-border-strong bg-bg-elevated text-text-primary hover:border-border-active";
          return (
            <button
              key={l}
              type="button"
              aria-pressed={suggested === i}
              onClick={() => suggest(i)}
              className={`flex aspect-square items-center justify-center rounded-[var(--radius-card)] border font-mono text-6xl font-bold transition ${selectedClass}`}
            >
              {l}
            </button>
          );
        })}
      </div>

      <p className="mt-auto text-center font-mono text-sm text-text-secondary">
        Question {props.ordinal} - {props.timerSecondsLeft}s
      </p>
    </div>
  );
}
