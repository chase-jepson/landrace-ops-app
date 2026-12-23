"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { REALTIME_LISTEN_TYPES } from "@supabase/supabase-js";
import { createBrowserClient } from "@/lib/supabase-browser";

export type TeamSnapshot = {
  id: string;
  name: string;
  avatar: string;
  isReady: boolean;
  players: string[];
  score?: number;
};

export type RoomEvent =
  | { type: "teams_updated"; teams: TeamSnapshot[] }
  | {
      type: "question_advance";
      ordinal: number;
      question_id: string;
      stem: string;
      options: string[];
      round: number;
      slot: number;
      is_speed: boolean;
      tts_url: string | null;
    }
  | {
      type: "reveal";
      ordinal: number;
      correct_index: number;
      explanation: string;
      source_course: string;
      source_lesson: string;
      per_team_correct: Record<string, boolean>;
    }
  | { type: "leaderboard"; round: number; teams: TeamSnapshot[] }
  | { type: "captain_reassigned"; team_id: string; new_captain_player_id: string }
  | { type: "kicked"; player_id: string }
  | { type: "game_ended"; final: TeamSnapshot[] }
  | { type: "suggestion"; team_id: string; ordinal: number; tally: Record<string, number> };

const EVENT_TYPES: RoomEvent["type"][] = [
  "teams_updated",
  "question_advance",
  "reveal",
  "leaderboard",
  "captain_reassigned",
  "kicked",
  "game_ended",
  "suggestion",
];

export function subscribeRoom(
  code: string,
  onEvent: (event: RoomEvent) => void,
): () => void {
  const supabase = createBrowserClient();
  let channel: RealtimeChannel = supabase.channel(`trivia:room:${code}`);
  for (const t of EVENT_TYPES) {
    channel = channel.on(
      REALTIME_LISTEN_TYPES.BROADCAST,
      { event: t },
      (msg: { payload: RoomEvent }) => onEvent(msg.payload),
    );
  }
  channel.subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
