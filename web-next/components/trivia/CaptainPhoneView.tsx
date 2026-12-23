"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

const LETTERS = ["A", "B", "C", "D"];

type Question = {
  ordinal: number;
  round: number;
  stem: string;
  options: string[];
};

type Props = {
  code: string;
  sessionToken: string;
  question: Question;
  tally: Record<string, number>;
  timerSecondsLeft: number;
};

export function CaptainPhoneView({ code, sessionToken, question, tally, timerSecondsLeft }: Props) {
  const [selected, setSelected] = useState<number | null>(null);
  const [locked, setLocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function lockIn() {
    if (selected === null) return;
    setSubmitting(true);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
      const resp = await fetch(`${apiBase}/api/trivia/rooms/${code}/lock-in`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Anon-Session-Token": sessionToken,
        },
        body: JSON.stringify({ chosen_index: selected }),
      });
      if (resp.ok) setLocked(true);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-[100dvh] flex-col gap-4 p-4">
      <header className="flex items-center justify-between text-sm font-medium">
        <span className="rounded-[var(--radius-pill)] border border-mint-glow bg-mint-soft px-3 py-1 text-mint">
          Captain
        </span>
        <span className="font-mono text-text-secondary">
          Q{question.ordinal} - {timerSecondsLeft}s
        </span>
      </header>

      <p className="text-lg font-medium leading-snug text-text-primary">
        {question.stem}
      </p>

      <div className="flex flex-col gap-3">
        {question.options.map((opt, i) => {
          const count = tally[String(i)] ?? 0;
          const showOptionText = opt !== LETTERS[i];
          const selectedClass =
            selected === i
              ? "border-mint-glow bg-mint-soft shadow-[0_0_0_3px_var(--mint-dim)]"
              : "border-border-strong bg-bg-elevated hover:border-border-active";
          return (
            <button
              key={i}
              type="button"
              aria-label={`${LETTERS[i]}: ${opt}`}
              aria-pressed={selected === i}
              onClick={() => !locked && setSelected(i)}
              disabled={locked}
              className={`flex items-center gap-3 rounded-[var(--radius-card)] border p-4 text-left transition disabled:opacity-60 ${selectedClass}`}
            >
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-mint-glow bg-bg-base font-mono text-lg font-bold text-mint">
                {LETTERS[i]}
              </span>
              {showOptionText ? (
                <span className="flex-1 text-base text-text-primary">
                  {opt}
                </span>
              ) : (
                <span className="flex-1" />
              )}
              {count > 0 ? (
                <span className="rounded-[var(--radius-pill)] border border-border-strong bg-bg-base px-2 py-1 text-xs text-text-secondary">
                  {count} suggest
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="mt-auto pt-4">
        <Button
          variant="primary"
          size="lg"
          onClick={lockIn}
          disabled={selected === null || locked || submitting}
          className="w-full"
        >
          {locked ? "Locked in" : "Lock in for team"}
        </Button>
      </div>
    </div>
  );
}
