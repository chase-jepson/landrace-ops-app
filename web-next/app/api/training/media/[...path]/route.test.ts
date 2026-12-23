import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
const { getUser, requireCourseAccess } = vi.hoisted(() => ({
  getUser: vi.fn(),
  requireCourseAccess: vi.fn()
}));
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({ auth: { getUser } })
}));
vi.mock("@/lib/training/access", () => ({ requireCourseAccess }));

import { signObjectUrl } from "@/lib/training/signed-media";
import { GET } from "./route";

const fetchMock = vi.fn();
const get = (...path: string[]) =>
  GET(new NextRequest("http://localhost/x"), { params: Promise.resolve({ path }) });

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock.mockReset());
  getUser.mockReset().mockResolvedValue({ data: { user: { id: "user-1" } } });
  requireCourseAccess.mockReset().mockResolvedValue("granted");
  vi.stubEnv("R2_ACCOUNT_ID", "account");
  vi.stubEnv("TRAINING_R2_BUCKET", "lessons");
  vi.stubEnv("TRAINING_R2_ACCESS_KEY_ID", "id");
  vi.stubEnv("TRAINING_R2_SECRET_ACCESS_KEY", "not-a-real-value");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/training/media", () => {
  it.each(["section.mp4", "poster.webp"])("redirects %s to a signed link that expires", async (file) => {
    const res = await get("course", "lesson", file);
    expect(res.status).toBe(302);
    const link = new URL(res.headers.get("location") ?? "");
    expect(link.host).toBe("account.r2.cloudflarestorage.com");
    expect(link.pathname).toBe(`/lessons/course/lesson/${file}`);
    expect(link.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(link.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(requireCourseAccess).toHaveBeenCalledWith("user-1", "course");
  });

  it("gives no link without access to the course", async () => {
    getUser.mockResolvedValue({ data: { user: null } });
    requireCourseAccess.mockResolvedValue("needs_account");
    const res = await get("course", "lesson", "section.mp4");
    expect(res.status).toBe(404);
    expect(res.headers.get("location")).toBeNull();
    expect(requireCourseAccess).toHaveBeenCalledWith(null, "course");
  });

  it.each([
    [["..", "lesson", "a.mp4"]],
    [["a/b", "lesson", "a.mp4"]],
    [["course", "lesson", ".hidden.mp4"]],
    [["course", "lesson", "a.exe"]],
    [["course", "a.mp4"]],
    [[]]
  ])("refuses the path %j", async (path) => {
    expect((await get(...path)).status).toBe(404);
    expect(getUser).not.toHaveBeenCalled();
  });

  it("returns captions itself and never shows the link", async () => {
    fetchMock.mockResolvedValue(new Response("WEBVTT"));
    const res = await get("course", "lesson", "section.vtt");
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("WEBVTT");
    expect(res.headers.get("location")).toBeNull();
    expect(String(fetchMock.mock.calls[0][0])).toContain("X-Amz-Signature=");
  });

  it("says so when the bucket is not set up", async () => {
    vi.stubEnv("TRAINING_R2_BUCKET", "");
    expect((await get("course", "lesson", "section.mp4")).status).toBe(500);
  });
});

describe("signObjectUrl", () => {
  it("matches the example in the AWS Signature Version 4 documentation", () => {
    // docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
    const link = signObjectUrl(
      {
        host: "examplebucket.s3.amazonaws.com",
        region: "us-east-1",
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
      },
      "test.txt",
      86400,
      new Date("2013-05-24T00:00:00Z")
    );
    expect(new URL(link).searchParams.get("X-Amz-Signature")).toBe(
      "aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404"
    );
  });
});
