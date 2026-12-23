"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { HostLobby } from "@/components/trivia/HostLobby";
import {
  subscribeRoom,
  RoomEvent,
  TeamSnapshot,
} from "@/lib/trivia/realtime";

type Phase = "lobby" | "question" | "reveal" | "leaderboard" | "wrapup";

export function HostRoomClient() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const [teams, setTeams] = useState<TeamSnapshot[]>([]);
  const [phase, setPhase] = useState<Phase>("lobby");

  useEffect(() => {
    const unsub = subscribeRoom(code, (evt: RoomEvent) => {
      if (evt.type === "teams_updated") setTeams(evt.teams);
      if (evt.type === "question_advance") setPhase("question");
      if (evt.type === "reveal") setPhase("reveal");
      if (evt.type === "leaderboard") setPhase("leaderboard");
      if (evt.type === "game_ended") setPhase("wrapup");
    });
    return unsub;
  }, [code]);

  // TODO(dev-only): restore to teams.length >= 2 before real-world usage.
  // Currently lowered to 1 so one person can test the full flow on a phone.
  const canStart = teams.length >= 1 && teams.every((t) => t.isReady);

  async function assignTeams() {
    const { postHost } = await import("@/lib/trivia/host-client");
    await postHost(`/api/trivia/rooms/${code}/assign-teams`);
  }

  async function start() {
    const { postHost } = await import("@/lib/trivia/host-client");
    await postHost(`/api/trivia/rooms/${code}/start`);
  }

  if (phase !== "lobby") {
    return (
      <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-12">
        <p className="text-center text-sm text-text-secondary">
          Phase: {phase}. Big-screen view wiring coming soon.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8 sm:py-12">
      <HostLobby
        code={code}
        teams={teams}
        canStart={canStart}
        onStart={start}
        onAssignTeams={assignTeams}
      />
    </main>
  );
}
