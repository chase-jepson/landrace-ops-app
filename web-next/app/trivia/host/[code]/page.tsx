import type { ReactElement } from "react";
import { requireFeature } from "@/lib/auth/require-feature";
import { HostRoomClient } from "./HostRoomClient";

export default async function HostRoomPage(): Promise<ReactElement> {
  await requireFeature("trivia_enabled");
  return <HostRoomClient />;
}
