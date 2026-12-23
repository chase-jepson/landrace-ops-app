import { hasRemoteMatch } from "next/dist/shared/lib/match-remote-pattern";
import { afterEach, describe, expect, it, vi } from "vitest";

async function isAllowed(url: string): Promise<boolean> {
  vi.resetModules();
  const { default: config } = await import("../../next.config");
  return hasRemoteMatch([], config.images?.remotePatterns ?? [], new URL(url));
}

afterEach(() => vi.unstubAllEnvs());

describe("image proxy hosts", () => {
  it("allows only the host in R2_PUBLIC_BASE_URL", async () => {
    vi.stubEnv("R2_PUBLIC_BASE_URL", "https://pub-example.r2.dev");
    expect(await isAllowed("https://pub-example.r2.dev/a.webp")).toBe(true);
    expect(await isAllowed("https://someone-else.r2.dev/a.webp")).toBe(false);
    expect(await isAllowed("http://pub-example.r2.dev/a.webp")).toBe(false);
  });

  it("allows no host when it is not set", async () => {
    vi.stubEnv("R2_PUBLIC_BASE_URL", "");
    expect(await isAllowed("https://pub-example.r2.dev/a.webp")).toBe(false);
  });
});
