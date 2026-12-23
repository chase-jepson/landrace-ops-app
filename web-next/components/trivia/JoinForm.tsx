"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

type JoinResult = {
  player_id: string;
  session_token: string;
  room: { code: string; game: string; status: string };
};

type Props = {
  code: string;
  onJoined: (result: JoinResult & { display_name: string }) => void;
};

const ROLE_OPTIONS: { value: string; label: string }[] = [
  { value: "", label: "No role" },
  { value: "cannabis_consultant", label: "Budtender / consultant" },
  { value: "floor_manager", label: "Floor manager" },
  { value: "inventory_manager", label: "Inventory / BOH" },
  { value: "buyer", label: "Buyer" },
  { value: "leadership", label: "Manager / leadership" },
  { value: "compliance_officer", label: "Compliance" },
];

export function JoinForm({ code, onJoined }: Props) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    setSubmitting(true);
    setError(null);
    try {
      const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
      const resp = await fetch(`${apiBase}/api/trivia/rooms/${code}/join`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ display_name: name, role: role || null }),
      });
      if (!resp.ok) {
        if (resp.status === 404) setError("Room not found");
        else if (resp.status === 403) setError("This room is no longer accepting players");
        else setError("Could not join. Try again.");
        return;
      }
      const body = (await resp.json()) as JoinResult;
      onJoined({ ...body, display_name: name });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card className="flex flex-col gap-6">
      <header className="text-center">
        <p className="text-xs font-medium uppercase tracking-[0.3em] text-text-secondary">
          Joining
        </p>
        <h2 className="mt-1 font-mono text-3xl font-bold tracking-wider text-mint">
          {code}
        </h2>
      </header>

      <Field label="Your name">
        <Input
          type="text"
          size="lg"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={40}
          placeholder="Your name"
        />
      </Field>

      <Field label="Role (optional)">
        <select
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="h-11 w-full rounded-[var(--radius-input)] border border-border-strong bg-bg-elevated px-4 text-base text-text-primary outline-none transition focus:border-mint-glow focus:shadow-[0_0_0_3px_var(--mint-dim)]"
        >
          {ROLE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      <Button
        variant="primary"
        size="lg"
        onClick={submit}
        disabled={!name.trim() || submitting}
        className="w-full"
      >
        {submitting ? "Joining..." : "Join"}
      </Button>
    </Card>
  );
}
