import { describe, it, expect } from "vitest";
import { NextRequest } from "next/server";
import { middleware } from "../../middleware";

describe("middleware, valid cookie echoes into request header", () => {
  it.each([
    "mint-dark",
    "orange-dark",
    "forest-light",
    "navy-light"
  ])("canna_theme=%s → x-canna-theme=%s", async (theme) => {
    const req = new NextRequest("https://example.com/", {
      headers: { cookie: `canna_theme=${theme}` }
    });
    const res = await middleware(req);
    expect(res.headers.get("x-middleware-request-x-canna-theme")).toBe(theme);
  });
});
