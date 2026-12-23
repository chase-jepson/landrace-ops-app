"use client";

import type { TeamSnapshot } from "@/lib/trivia/realtime";
import { HorseRace } from "@/components/trivia/HorseRace";

type Question = {
  ordinal: number;
  round: number;
  slot: number;
  stem: string;
  options: string[];
  isSpeed: boolean;
  ttsUrl: string | null;
};

type Props = {
  question: Question;
  timerSecondsLeft: number;
  teams: TeamSnapshot[];
};

const LETTERS = ["A", "B", "C", "D"];

export function HostQuestionView({ question, timerSecondsLeft, teams }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <header className="flex items-center justify-between gap-4 text-sm font-medium text-text-secondary">
        <span>Question {question.ordinal} of 20</span>
        <span>Round {question.round}</span>
        <span className="font-mono text-2xl font-bold text-mint sm:text-3xl">
          {timerSecondsLeft}s
        </span>
      </header>

      {question.isSpeed ? (
        <div className="animate-pulse rounded-[var(--radius-card)] border border-warning bg-warning/10 px-4 py-3 text-center text-sm font-semibold uppercase tracking-wider text-warning">
          Speed Question
        </div>
      ) : null}

      <h1 className="text-balance text-3xl font-semibold leading-tight text-text-primary sm:text-4xl lg:text-5xl">
        {question.stem}
      </h1>

      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {question.options.map((opt, i) => (
          <li
            key={i}
            className="flex items-center gap-4 rounded-[var(--radius-card)] border border-border-strong bg-bg-elevated p-5"
          >
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-mint-glow bg-mint-soft font-mono text-xl font-bold text-mint">
              {LETTERS[i]}
            </span>
            <span className="text-base text-text-primary sm:text-lg">{opt}</span>
          </li>
        ))}
      </ol>

      <HorseRace teams={teams} />
    </div>
  );
}
