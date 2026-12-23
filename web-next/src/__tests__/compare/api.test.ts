import { beforeEach, describe, expect, it, vi } from "vitest";

// 32-uat: auth-gated compare routes attach a Supabase Bearer token via
// createBrowserClient().auth.getSession(). Stub it at module scope so the
// Bearer helper resolves in test without hitting real Supabase.
vi.mock("@/lib/supabase-browser", () => ({
  createBrowserClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "test-token" } },
      }),
    },
  }),
}));

import {
  ApiError,
  createRun,
  errorCopy,
  fetchRunStatus,
  ingestMenuByDispensary,
  searchHomeStores,
} from "@/lib/compare/api";

function mockFetch(response: {
  ok: boolean;
  status: number;
  body?: unknown;
  bodyText?: string;
}): ReturnType<typeof vi.fn> {
  const fn = vi.fn(async () => ({
    ok: response.ok,
    status: response.status,
    json: async () => {
      if (response.bodyText !== undefined) {
        throw new Error("non-JSON body");
      }
      return response.body;
    },
  }));
  vi.stubGlobal("fetch", fn);
  return fn;
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe("compare/api", () => {
  it("searchHomeStores returns the parsed results body on 200", async () => {
    const fetchFn = mockFetch({
      ok: true,
      status: 200,
      body: {
        results: [
          {
            id: "d1",
            name: "Acme",
            city: "SF",
            state: "CA",
            lat: 37.7,
            lng: -122.4,
          },
        ],
      },
    });
    const r = await searchHomeStores("acme");
    expect(r.results).toHaveLength(1);
    expect(r.results[0].name).toBe("Acme");
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const call = fetchFn.mock.calls[0];
    expect(String(call[0])).toContain("/api/compare/home-search?q=acme&limit=10");
    expect(call[1]?.credentials).toBe("include");
  });

  it("createRun throws ApiError(400, email_invalid) on 400 body", async () => {
    mockFetch({
      ok: false,
      status: 400,
      body: {
        detail: {
          error: { code: "email_invalid", message: "bad email" },
        },
      },
    });
    await expect(
      createRun({
        home_dispensary_id: "d1",
        parse_id: "p1",
        email: "a@b.co",
      }),
    ).rejects.toMatchObject({
      name: "ApiError",
      status: 400,
      code: "email_invalid",
      message: "bad email",
    });
  });

  it("createRun throws ApiError(429, free_tier_exhausted) on 429", async () => {
    mockFetch({
      ok: false,
      status: 429,
      body: {
        detail: {
          error: { code: "free_tier_exhausted", message: "one free run" },
        },
      },
    });
    await expect(
      createRun({
        home_dispensary_id: "d1",
        parse_id: "p1",
        email: "a@b.co",
      }),
    ).rejects.toMatchObject({
      status: 429,
      code: "free_tier_exhausted",
    });
  });

  it("ingestMenuByDispensary keeps the API's reason when it cannot read the menu", async () => {
    mockFetch({
      ok: false,
      status: 422,
      body: {
        detail: {
          error: "menu_unreadable",
          code: "ingest_failed",
          message: "my-store.csv: We could not match these required fields",
        },
      },
    });
    await expect(ingestMenuByDispensary("d1")).rejects.toMatchObject({
      status: 422,
      code: "ingest_failed",
      message: "my-store.csv: We could not match these required fields",
    });
  });

  it("keeps the code but hides the raw server text when there is no message", async () => {
    mockFetch({
      ok: false,
      status: 422,
      body: { detail: { error: "no_menu_url_on_file", code: "no_menu_url" } },
    });
    await expect(ingestMenuByDispensary("d1")).rejects.toMatchObject({
      code: "no_menu_url",
      message: "HTTP 422",
    });
  });

  it("fetchRunStatus on non-JSON error body still throws ApiError with unknown_error", async () => {
    mockFetch({ ok: false, status: 502, bodyText: "bad gateway" });
    await expect(fetchRunStatus("r1")).rejects.toBeInstanceOf(ApiError);
    await expect(fetchRunStatus("r1")).rejects.toMatchObject({
      status: 502,
      code: "unknown_error",
    });
  });

  it("errorCopy returns operator-facing strings for all Plan 32-11 codes", () => {
    expect(errorCopy("email_invalid")).toMatch(/email domain/);
    expect(errorCopy("free_tier_exhausted")).toMatch(/free comparison/);
    expect(errorCopy("wat")).toMatch(/Something went wrong/);
  });
});
