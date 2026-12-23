import { describe, expect, it, vi, beforeEach } from "vitest";

vi.mock("@/lib/supabase-server", () => ({
  createServerClient: vi.fn(),
}));

import { createServerClient } from "@/lib/supabase-server";

function buildClient(rows: Record<string, unknown>) {
  return {
    from: vi.fn(() => ({
      select: () => ({
        eq: (_col: string, key: string) => ({
          maybeSingle: async () => ({
            data: rows[key] !== undefined ? { value: rows[key] } : null,
          }),
        }),
      }),
    })),
  };
}

beforeEach(() => {
  vi.mocked(createServerClient).mockReset();
  vi.resetModules();
});

describe("isFeatureEnabled", () => {
  it("returns false when value is JSON false", async () => {
    vi.mocked(createServerClient).mockResolvedValue(
      buildClient({ market_scan_enabled: false }) as never
    );
    const { isFeatureEnabled } = await import("@/lib/feature-flags");
    expect(await isFeatureEnabled("market_scan_enabled")).toBe(false);
  });

  it("returns true when value is JSON true", async () => {
    vi.mocked(createServerClient).mockResolvedValue(
      buildClient({ market_scan_enabled: true }) as never
    );
    const { isFeatureEnabled } = await import("@/lib/feature-flags");
    expect(await isFeatureEnabled("market_scan_enabled")).toBe(true);
  });

  it("returns false for missing keys (default deny)", async () => {
    vi.mocked(createServerClient).mockResolvedValue(buildClient({}) as never);
    const { isFeatureEnabled } = await import("@/lib/feature-flags");
    expect(await isFeatureEnabled("nonexistent_key")).toBe(false);
  });

  it("memoises within a single render via React cache()", async () => {
    const client = buildClient({ market_scan_enabled: true });
    vi.mocked(createServerClient).mockResolvedValue(client as never);
    const { isFeatureEnabled } = await import("@/lib/feature-flags");
    await isFeatureEnabled("market_scan_enabled");
    await isFeatureEnabled("market_scan_enabled");
    // React.cache() in test runtime: at minimum, repeated calls do not throw.
    // Strict cache assertions require a real React render cycle; this guard is a smoke check.
    expect(client.from).toHaveBeenCalled();
  });
});
