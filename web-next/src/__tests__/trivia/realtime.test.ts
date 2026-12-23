import { describe, it, expect, vi } from "vitest";
import { subscribeRoom, RoomEvent } from "@/lib/trivia/realtime";

vi.mock("@/lib/supabase-browser", () => ({
  createBrowserClient: () => {
    const handlers: Record<string, ((msg: { payload: unknown }) => void)[]> = {};
    const channel = {
      _name: "" as string,
      on(_type: string, opts: { event: string }, cb: (msg: { payload: unknown }) => void) {
        (handlers[opts.event] ||= []).push(cb);
        return channel;
      },
      subscribe() {
        return channel;
      },
      _trigger(event: string, payload: unknown) {
        (handlers[event] || []).forEach((cb) => cb({ payload }));
      },
    };
    return {
      channel: (name: string) => {
        channel._name = name;
        (globalThis as any).__lastChannel = channel;
        return channel;
      },
      removeChannel: vi.fn(),
    };
  },
}));

describe("subscribeRoom", () => {
  it("opens a channel named trivia:room:CODE", () => {
    const unsub = subscribeRoom("LAND-A2XQ7K", () => {});
    expect((globalThis as any).__lastChannel._name).toBe("trivia:room:LAND-A2XQ7K");
    unsub();
  });

  it("forwards teams_updated broadcasts to the callback", () => {
    const received: RoomEvent[] = [];
    const unsub = subscribeRoom("LAND-A2XQ7K", (evt) => received.push(evt));
    (globalThis as any).__lastChannel._trigger("teams_updated", {
      type: "teams_updated",
      teams: [{ id: "t1", name: "Gorilla", avatar: "G", isReady: true, players: [] }],
    });
    expect(received).toHaveLength(1);
    expect(received[0]?.type).toBe("teams_updated");
    unsub();
  });
});
