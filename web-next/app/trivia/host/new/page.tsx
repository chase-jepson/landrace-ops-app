import type { ReactElement } from "react";
import { requireFeature } from "@/lib/auth/require-feature";
import { NewRoomClient } from "./NewRoomClient";

export default async function NewTriviaRoomPage(): Promise<ReactElement> {
  await requireFeature("trivia_enabled");
  return <NewRoomClient />;
}
