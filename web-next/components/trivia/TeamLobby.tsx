"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

const PRESET_NAMES = [
  "Gorilla Glue", "Sour Diesel", "Purple Haze", "Wedding Cake",
  "Northern Lights", "OG Kush", "Blue Dream", "Pineapple Express",
  "Granddaddy Purple", "Jack Herer", "White Widow", "Girl Scout Cookies",
];

const PRESET_AVATARS = ["🌿", "🦍", "🔥", "🌫️", "🍪", "🌌", "🍍", "💧", "⚡", "🌳"];

type Props = {
  teamId: string;
  initialName: string;
  initialAvatar: string;
  captainName: string;
  teammates: string[];
  isCaptain: boolean;
  sessionToken: string;
  onReady: (isReady: boolean) => void;
};

export function TeamLobby(props: Props) {
  const [name, setName] = useState(props.initialName);
  const [avatar, setAvatar] = useState(props.initialAvatar);
  const [submitting, setSubmitting] = useState(false);

  async function markReady() {
    setSubmitting(true);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
      const resp = await fetch(`${apiBase}/api/trivia/teams/${props.teamId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-Anon-Session-Token": props.sessionToken,
        },
        body: JSON.stringify({ name, avatar, is_ready: true }),
      });
      if (resp.ok) {
        props.onReady(true);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="flex flex-col gap-6">
      <header className="flex items-center gap-3">
        <span className="text-4xl" aria-hidden="true">{avatar}</span>
        <div>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-text-secondary">
            Your team
          </p>
          <p className="text-lg font-semibold text-text-primary">
            {name || "Pick a name"}
          </p>
        </div>
      </header>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-xs font-medium uppercase tracking-wide text-text-secondary">
          Avatar
        </legend>
        <div className="flex flex-wrap gap-2">
          {PRESET_AVATARS.map((a) => {
            const selected = a === avatar;
            return (
              <button
                key={a}
                type="button"
                aria-pressed={selected}
                onClick={() => setAvatar(a)}
                disabled={!props.isCaptain}
                className={`flex h-12 w-12 items-center justify-center rounded-full border text-2xl transition disabled:opacity-50 ${
                  selected
                    ? "border-mint-glow bg-mint-soft shadow-[0_0_0_3px_var(--mint-dim)]"
                    : "border-border-strong bg-bg-elevated hover:border-border-active"
                }`}
              >
                {a}
              </button>
            );
          })}
        </div>
      </fieldset>

      <Field label="Team name">
        <Input
          type="text"
          size="lg"
          value={name}
          onChange={(e) => setName(e.target.value)}
          disabled={!props.isCaptain}
          list="preset-names"
          placeholder="Team name"
        />
      </Field>
      <datalist id="preset-names">
        {PRESET_NAMES.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>

      <div className="flex flex-col gap-1 rounded-[var(--radius-input)] border border-border bg-bg-base px-4 py-3 text-sm">
        <p className="text-text-secondary">
          <span className="font-medium text-text-primary">Captain:</span>{" "}
          {props.captainName}
        </p>
        <p className="text-text-secondary">
          <span className="font-medium text-text-primary">Teammates:</span>{" "}
          {props.teammates.length > 0 ? props.teammates.join(", ") : "(none yet)"}
        </p>
      </div>

      {props.isCaptain ? (
        <Button
          variant="primary"
          size="lg"
          onClick={markReady}
          disabled={submitting}
          className="w-full"
        >
          {submitting ? "Locking in..." : <>We&apos;re ready</>}
        </Button>
      ) : (
        <p className="text-center text-sm text-text-muted">
          Waiting for the captain to lock in the team.
        </p>
      )}
    </Card>
  );
}
