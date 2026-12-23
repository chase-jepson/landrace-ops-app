import { beforeEach, describe, expect, it, vi } from "vitest";

const { isFeatureEnabled, createServerClient } = vi.hoisted(() => ({
  isFeatureEnabled: vi.fn(),
  createServerClient: vi.fn()
}));

vi.mock("@/lib/feature-flags", () => ({ isFeatureEnabled }));
vi.mock("@/lib/supabase-server", () => ({ createServerClient }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  }
}));

import { requireFeature } from "@/lib/auth/require-feature";

function signInAs(role: string | null): void {
  createServerClient.mockResolvedValue({
    auth: { getUser: async () => ({ data: { user: role ? { id: "u-1" } : null } }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { role } }) }) })
    })
  });
}

beforeEach(() => vi.clearAllMocks());

describe("requireFeature", () => {
  it("lets everyone in when the flag is on", async () => {
    isFeatureEnabled.mockResolvedValue(true);
    signInAs(null);
    await expect(requireFeature("trivia_enabled")).resolves.toBeUndefined();
  });

  it("answers 404 to a signed-out visitor when the flag is off", async () => {
    isFeatureEnabled.mockResolvedValue(false);
    signInAs(null);
    await expect(requireFeature("trivia_enabled")).rejects.toThrow("NOT_FOUND");
  });

  it("answers 404 to a signed-in non-admin when the flag is off", async () => {
    isFeatureEnabled.mockResolvedValue(false);
    signInAs("user");
    await expect(requireFeature("trivia_enabled")).rejects.toThrow("NOT_FOUND");
  });

  it("lets an admin in when the flag is off", async () => {
    isFeatureEnabled.mockResolvedValue(false);
    signInAs("admin");
    await expect(requireFeature("trivia_enabled")).resolves.toBeUndefined();
  });
});
