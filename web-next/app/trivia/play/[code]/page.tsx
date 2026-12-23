"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { JoinForm } from "@/components/trivia/JoinForm";
import { TeamLobby } from "@/components/trivia/TeamLobby";
import { CaptainPhoneView } from "@/components/trivia/CaptainPhoneView";
import { TeammatePhoneView } from "@/components/trivia/TeammatePhoneView";
import {
  loadSession,
  saveSession,
  AnonSession,
} from "@/lib/trivia/anon-session";
import {
  subscribeRoom,
  RoomEvent,
  TeamSnapshot,
} from "@/lib/trivia/realtime";

type Phase = "join" | "lobby" | "question" | "reveal" | "leaderboard" | "wrapup";

type CurrentQuestion = {
  ordinal: number;
  round: number;
  stem: string;
  options: string[];
  is_speed: boolean;
};

const NARROW_MAIN = "mx-auto w-full max-w-md px-4 py-6 sm:py-10";
const PHONE_MAIN = "mx-auto w-full max-w-md";

export default function PlayPage() {
  const params = useParams<{ code: string }>();
  const code = params.code;
  const [session, setSession] = useState<AnonSession | null>(null);
  const [phase, setPhase] = useState<Phase>("join");
  const [teams, setTeams] = useState<TeamSnapshot[]>([]);
  const [currentQ, setCurrentQ] = useState<CurrentQuestion | null>(null);
  const [tally, setTally] = useState<Record<string, number>>({});
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(25);

  useEffect(() => {
    setSession(loadSession(code));
  }, [code]);

  useEffect(() => {
    if (!session) return;
    const unsub = subscribeRoom(code, (evt: RoomEvent) => {
      if (evt.type === "teams_updated") {
        setTeams(evt.teams);
        if (phase === "join") setPhase("lobby");
      }
      if (evt.type === "question_advance") {
        setCurrentQ({
          ordinal: evt.ordinal,
          round: evt.round,
          stem: evt.stem,
          options: evt.options,
          is_speed: evt.is_speed,
        });
        setTally({});
        setTimerSecondsLeft(evt.is_speed ? 12 : 25);
        setPhase("question");
      }
      if (evt.type === "reveal") setPhase("reveal");
      if (evt.type === "leaderboard") setPhase("leaderboard");
      if (evt.type === "game_ended") setPhase("wrapup");
      if (evt.type === "suggestion") setTally(evt.tally ?? {});
    });
    return unsub;
  }, [session, code, phase]);

  useEffect(() => {
    if (phase !== "question" || timerSecondsLeft <= 0) return;
    const t = setTimeout(() => setTimerSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [phase, timerSecondsLeft]);

  if (!session) {
    return (
      <main className={NARROW_MAIN}>
        <JoinForm
          code={code}
          onJoined={(result) => {
            const s: AnonSession = {
              code: result.room.code,
              playerId: result.player_id,
              sessionToken: result.session_token,
              displayName: result.display_name,
            };
            saveSession(s);
            setSession(s);
          }}
        />
      </main>
    );
  }

  // Look up the player's team from the teams roster. The TeamSnapshot
  // shape includes a captain_player_id field exposed by the server roster
  // query (Task 5.3).
  const myTeam = teams.find((t) =>
    (t as TeamSnapshot & { captain_player_id?: string }).captain_player_id ||
      t.players.some((p) => p === session.displayName)
  ) as (TeamSnapshot & { captain_player_id?: string; captain_name?: string }) | undefined;

  const isCaptain = !!myTeam && myTeam.captain_player_id === session.playerId;

  if (phase === "lobby" && myTeam) {
    return (
      <main className={NARROW_MAIN}>
        <TeamLobby
          teamId={myTeam.id}
          initialName={myTeam.name}
          initialAvatar={myTeam.avatar}
          captainName={myTeam.captain_name ?? "TBD"}
          teammates={myTeam.players}
          isCaptain={isCaptain}
          sessionToken={session.sessionToken}
          onReady={() => {}}
        />
      </main>
    );
  }

  if (phase === "question" && currentQ && myTeam) {
    if (isCaptain) {
      return (
        <main className={PHONE_MAIN}>
          <CaptainPhoneView
            code={code}
            sessionToken={session.sessionToken}
            question={currentQ}
            tally={tally}
            timerSecondsLeft={timerSecondsLeft}
          />
        </main>
      );
    }
    return (
      <main className={PHONE_MAIN}>
        <TeammatePhoneView
          code={code}
          sessionToken={session.sessionToken}
          teamName={myTeam.name}
          teamAvatar={myTeam.avatar}
          captainName={myTeam.captain_name ?? "captain"}
          ordinal={currentQ.ordinal}
          timerSecondsLeft={timerSecondsLeft}
        />
      </main>
    );
  }

  return (
    <main className={NARROW_MAIN}>
      <p className="text-center text-sm text-text-secondary">
        Phase: {phase}. Watch the big screen.
      </p>
    </main>
  );
}
