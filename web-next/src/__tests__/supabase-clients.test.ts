import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

beforeEach(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://stub.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "stub-anon-key";
});

describe("Supabase client factories", () => {
  it("createBrowserClient returns a client with a .from method", async () => {
    const { createBrowserClient } = await import("../../lib/supabase-browser");
    const client = createBrowserClient();
    expect(client).toBeDefined();
    expect(typeof client.from).toBe("function");
    expect(typeof client.auth).toBe("object");
  });

  it("createBrowserClient throws if NEXT_PUBLIC_SUPABASE_URL missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    const { createBrowserClient } = await import("../../lib/supabase-browser");
    expect(() => createBrowserClient()).toThrow();
  });

  it("createSupabaseMiddlewareClient accepts (request, response) and returns a client", async () => {
    const { NextRequest, NextResponse } = await import("next/server");
    const { createSupabaseMiddlewareClient } = await import(
      "../../lib/supabase-middleware"
    );
    const req = new NextRequest("https://example.com/");
    const res = NextResponse.next();
    const client = createSupabaseMiddlewareClient(req, res);
    expect(client).toBeDefined();
    expect(typeof client.from).toBe("function");
  });

  it("all factories import from @supabase/ssr (not @supabase/supabase-js runtime)", () => {
    const files = [
      "web-next/lib/supabase-browser.ts",
      "web-next/lib/supabase-server.ts",
      "web-next/lib/supabase-middleware.ts"
    ];
    for (const rel of files) {
      const src = readFileSync(path.resolve(__dirname, "../../..", rel), "utf8");
      expect(src, `${rel} must import from @supabase/ssr`).toContain('from "@supabase/ssr"');
      const directCreateRuntime = src.match(/^import \{[^}]+\} from "@supabase\/supabase-js"/gm);
      expect(directCreateRuntime, `${rel} should not runtime-import from @supabase/supabase-js`).toBeNull();
    }
  });

  it("middleware factory source includes cache-control: private, no-store", () => {
    const src = readFileSync(
      path.resolve(__dirname, "../../lib/supabase-middleware.ts"),
      "utf8"
    );
    expect(src).toContain("cache-control");
    expect(src).toContain("private, no-store");
  });

  it("server + middleware factories use setAll pattern (v0.10+ compliance)", () => {
    for (const rel of ["web-next/lib/supabase-server.ts", "web-next/lib/supabase-middleware.ts"]) {
      const src = readFileSync(path.resolve(__dirname, "../../..", rel), "utf8");
      expect(src, `${rel} must implement setAll`).toContain("setAll(");
      expect(src, `${rel} must implement getAll`).toContain("getAll(");
    }
  });
});
