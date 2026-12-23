"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Game = "cannabis_knowledge" | "retail_operations";
type TeamAssignment = "auto_balance" | "auto_by_role" | "free_pick";

type Props = {
  onCreated: (code: string) => void;
};

type RadioOption<T extends string> = {
  value: T;
  label: string;
  helper?: string;
};

const GAME_OPTIONS: RadioOption<Game>[] = [
  {
    value: "cannabis_knowledge",
    label: "Cannabis Knowledge",
    helper: "for your floor staff",
  },
  {
    value: "retail_operations",
    label: "Retail Operations",
    helper: "for your managers and leadership",
  },
];

const TEAM_ASSIGNMENT_OPTIONS: RadioOption<TeamAssignment>[] = [
  { value: "auto_balance", label: "Auto-balance by headcount" },
  { value: "auto_by_role", label: "Auto-balance by role mix" },
  { value: "free_pick", label: "Players pick their own teams" },
];

export function CreateRoomForm({ onCreated }: Props) {
  const [game, setGame] = useState<Game>("cannabis_knowledge");
  const [teamAssignment, setTeamAssignment] = useState<TeamAssignment>("auto_balance");
  const [musicEnabled, setMusicEnabled] = useState(false);
  const [lateJoinAllowed, setLateJoinAllowed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const { postHost } = await import("@/lib/trivia/host-client");
      const resp = await postHost("/api/trivia/rooms", {
        game,
        team_assignment: teamAssignment,
        music_enabled: musicEnabled,
        late_join_allowed: lateJoinAllowed,
      });
      if (!resp.ok) {
        if (resp.status === 401) {
          setError("Your session expired. Please sign in again.");
        } else {
          setError("Could not create room. Please try again.");
        }
        return;
      }
      const body = await resp.json();
      onCreated(body.code);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="flex flex-col gap-6">
      <div>
        <h2 className="text-2xl font-semibold text-text-primary">
          Start a Landrace Trivia room
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          Pick a game, choose how teams form, and share the join URL with players.
        </p>
      </div>

      <RadioGroup
        legend="Game"
        name="game"
        value={game}
        options={GAME_OPTIONS}
        onChange={setGame}
      />

      <RadioGroup
        legend="Team assignment"
        name="team_assignment"
        value={teamAssignment}
        options={TEAM_ASSIGNMENT_OPTIONS}
        onChange={setTeamAssignment}
      />

      <fieldset className="flex flex-col gap-3">
        <legend className="text-xs font-medium uppercase tracking-wide text-text-secondary">
          Options
        </legend>
        <CheckboxRow
          checked={musicEnabled}
          onChange={setMusicEnabled}
          label="Play music clips during answer windows"
        />
        <CheckboxRow
          checked={lateJoinAllowed}
          onChange={setLateJoinAllowed}
          label="Allow players to join after the first question"
        />
      </fieldset>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Button
        variant="primary"
        size="lg"
        onClick={submit}
        disabled={submitting}
        className="w-full"
      >
        {submitting ? "Creating..." : "Create room"}
      </Button>
    </Card>
  );
}

type RadioGroupProps<T extends string> = {
  legend: string;
  name: string;
  value: T;
  options: RadioOption<T>[];
  onChange: (v: T) => void;
};

function RadioGroup<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
}: RadioGroupProps<T>) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-xs font-medium uppercase tracking-wide text-text-secondary">
        {legend}
      </legend>
      <div className="flex flex-col gap-2">
        {options.map((opt) => {
          const selected = value === opt.value;
          return (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-start gap-3 rounded-[var(--radius-input)] border bg-bg-elevated px-4 py-3 transition ${
                selected
                  ? "border-mint-glow shadow-[0_0_0_3px_var(--mint-dim)]"
                  : "border-border-strong hover:border-border-active"
              }`}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={selected}
                onChange={() => onChange(opt.value)}
                className="mt-1 h-4 w-4 accent-mint"
              />
              <span className="flex flex-col">
                <span className="text-sm font-medium text-text-primary">
                  {opt.label}
                </span>
                {opt.helper ? (
                  <span className="text-xs text-text-muted">{opt.helper}</span>
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

type CheckboxRowProps = {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
};

function CheckboxRow({ checked, onChange, label }: CheckboxRowProps) {
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-[var(--radius-input)] border border-border-strong bg-bg-elevated px-4 py-3 transition hover:border-border-active">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-4 w-4 accent-mint"
      />
      <span className="text-sm text-text-primary">{label}</span>
    </label>
  );
}
