import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

// Phase 3.3 (test-coverage fix-pass): cover web-next/01 M-8 — the
// /api/cert/by-user-course route is the JS-side authorization gate behind
// a service-role Supabase client. If the JS check is removed, the route
// would silently return any user's cert. These tests pin the gate.
//
// Current behavior (per route.ts at writing): cross-user query returns 403
// (NOT 404). The gap-fill plan flags this as a 404-vs-403 enumeration
// concern; these tests document the actual response and lock in the gate.

vi.hoisted(() => {
  process.env.NEXT_PUBLIC_API_BASE_URL = "https://api.example.com";
});

const getUserMock = vi.fn();
vi.mock("@/lib/supabase-server", () => ({
  createServerClient: async () => ({
    auth: { getUser: getUserMock }
  })
}));

interface QueryShape {
  data: unknown;
}

const completionResponse: { value: QueryShape } = { value: { data: null } };
const adminResponse: { value: QueryShape } = { value: { data: null } };
const memberResponse: { value: QueryShape } = { value: { data: [] } };

vi.mock("@/lib/supabase-service-role", () => ({
  createServiceRoleClient: () => ({
    from: (table: string) => {
      if (table === "user_path_completion") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => completionResponse.value
              })
            })
          })
        };
      }
      if (table === "organization_admins") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => adminResponse.value
            })
          })
        };
      }
      if (table === "organization_members") {
        return {
          select: () => ({
            eq: async () => memberResponse.value
          })
        };
      }
      throw new Error(`unexpected table ${table}`);
    }
  })
}));

const fetchMock = vi.fn();
const originalFetch = globalThis.fetch;

import { GET } from "./route";

function makeReq(query: string): Request {
  return new Request(`http://localhost/api/cert/by-user-course${query}`);
}

beforeEach(() => {
  getUserMock.mockReset();
  completionResponse.value = { data: null };
  adminResponse.value = { data: null };
  memberResponse.value = { data: [] };
  fetchMock.mockReset();
  globalThis.fetch = fetchMock as typeof fetch;
});

afterAll(() => {
  globalThis.fetch = originalFetch;
});

describe("/api/cert/by-user-course auth gate (web-next/01 M-8)", () => {
  it("returns 400 when user_id is missing", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "viewer-1" } } });
    const res = await GET(makeReq("?course_id=course-1"));
    expect(res.status).toBe(400);
  });

  it("returns 400 when course_id is missing", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "viewer-1" } } });
    const res = await GET(makeReq("?user_id=user-1"));
    expect(res.status).toBe(400);
  });

  it("returns 401 when the viewer is anonymous", async () => {
    getUserMock.mockResolvedValue({ data: { user: null } });
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 404 when the (user, course) pair has no completion row", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });
    completionResponse.value = { data: null };
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 200 + PDF bytes when the viewer is the cert owner", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });
    completionResponse.value = { data: { id: "cert-uuid-1" } };
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream(),
      headers: new Headers({
        "content-disposition": 'attachment; filename="cert.pdf"'
      })
    });
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain("cert.pdf");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.example.com/api/cert/cert-uuid-1/pdf"
    );
  });

  it("returns 403 when viewer is NOT the target user and shares no org admin row", async () => {
    // Cross-user lookup. Viewer (viewer-1) querying user-1's cert.
    // The viewer is not an admin of any org the target belongs to.
    getUserMock.mockResolvedValue({ data: { user: { id: "viewer-1" } } });
    completionResponse.value = { data: { id: "cert-uuid-1" } };
    adminResponse.value = { data: null };
    memberResponse.value = { data: [{ org_id: "org-A" }] };
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 200 when viewer admins an org the target belongs to", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "viewer-1" } } });
    completionResponse.value = { data: { id: "cert-uuid-1" } };
    adminResponse.value = { data: { org_id: "org-A" } };
    memberResponse.value = { data: [{ org_id: "org-A" }, { org_id: "org-B" }] };
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      body: new ReadableStream(),
      headers: new Headers({})
    });
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
  });

  it("returns 502 when the cert renderer upstream fails", async () => {
    getUserMock.mockResolvedValue({ data: { user: { id: "user-1" } } });
    completionResponse.value = { data: { id: "cert-uuid-1" } };
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      body: new ReadableStream(),
      headers: new Headers({})
    });
    const res = await GET(makeReq("?user_id=user-1&course_id=course-1"));
    expect(res.status).toBe(502);
  });
});
