"use client";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

type Team = {
  id: string;
  name: string;
  avatar: string;
  isReady: boolean;
  players: string[];
};

type Props = {
  code: string;
  teams: Team[];
  canStart: boolean;
  onStart: () => void;
  onAssignTeams?: () => void;
};

export function HostLobby({ code, teams, canStart, onStart, onAssignTeams }: Props) {
  const joinUrl = typeof window !== "undefined"
    ? `${window.location.origin}/trivia/play/${code}`
    : `/trivia/play/${code}`;

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col items-center gap-3 text-center">
        <h1 className="text-base font-medium uppercase tracking-[0.3em] text-text-secondary">
          Landrace Trivia
        </h1>
        <div className="text-6xl font-mono font-bold tracking-wider text-mint sm:text-7xl">
          {code}
        </div>
        <p className="break-all font-mono text-sm text-text-muted">
          {joinUrl}
        </p>
      </header>

      {onAssignTeams ? (
        <div className="flex justify-center">
          <Button variant="ghost" onClick={onAssignTeams}>
            Assign Teams
          </Button>
        </div>
      ) : null}

      <section className="flex flex-col gap-3">
        {teams.length === 0 ? (
          <Card className="text-center text-sm text-text-muted">
            Waiting for players to join...
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {teams.map((team) => (
              <Card
                key={team.id}
                className={`flex flex-col gap-2 !p-4 transition ${
                  team.isReady
                    ? "border-mint-glow bg-mint-soft"
                    : ""
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="text-3xl" aria-hidden="true">
                    {team.avatar}
                  </span>
                  <span className="text-base font-semibold text-text-primary">
                    {team.name}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-text-secondary">
                  <span>{team.players.length} players</span>
                  {team.isReady ? (
                    <span className="rounded-[var(--radius-pill)] border border-mint-glow bg-mint-soft px-2 py-0.5 text-mint">
                      Ready
                    </span>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      <div className="flex justify-center">
        <Button
          variant="primary"
          size="lg"
          onClick={onStart}
          disabled={!canStart}
          className="min-w-48"
        >
          Start game
        </Button>
      </div>
    </div>
  );
}
