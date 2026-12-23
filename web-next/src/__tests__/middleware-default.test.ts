import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

// The request-header override emitted by `NextResponse.next({ request: { headers } })`
// is encoded onto the response via two headers:
//   - x-middleware-override-headers: "h1,h2,..." (comma-separated list of forwarded names)
//   - x-middleware-request-<name>: "<value>"   (per-header value)
// We assert on `x-middleware-request-x-canna-theme` directly since that's the stable
// contract the layout reads via `headers().get("x-canna-theme")`.

describe("middleware, default theme behavior", () => {
  it("missing canna_theme cookie stamps x-canna-theme: mint-dark", async () => {
    const req = new NextRequest("https://example.com/");
    const res = await middleware(req);
    expect(res.headers.get("x-middleware-override-headers")).toContain("x-canna-theme");
    expect(res.headers.get("x-middleware-request-x-canna-theme")).toBe("mint-dark");
  });

  it("invalid cookie value falls back to mint-dark", async () => {
    const req = new NextRequest("https://example.com/", {
      headers: { cookie: "canna_theme=hot-pink" }
    });
    const res = await middleware(req);
    expect(res.headers.get("x-middleware-request-x-canna-theme")).toBe("mint-dark");
  });
});
