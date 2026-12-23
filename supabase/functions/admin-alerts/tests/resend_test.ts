// Resend wrapper tests — assert payload shape and headers without making
// any real network calls. We monkey-patch globalThis.fetch so we can capture
// the request and return a canned response.
//
// Run from the repo root:
//   deno test --allow-env --config supabase/functions/admin-alerts/deno.json \
//     supabase/functions/admin-alerts/tests/resend_test.ts

import { assertEquals, assertStringIncludes } from "std/assert";
import { sendAlertEmail } from "../resend.ts";

interface CapturedRequest {
  url: string;
  init: RequestInit;
}

function installFetchStub(
  responseBody: unknown,
  status = 200,
): { calls: CapturedRequest[]; restore: () => void } {
  const original = globalThis.fetch;
  const calls: CapturedRequest[] = [];
  globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    calls.push({ url, init: init ?? {} });
    return Promise.resolve(
      new Response(JSON.stringify(responseBody), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
    // deno-lint-ignore no-explicit-any
  }) as any;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

Deno.test("sendAlertEmail POSTs to api.resend.com/emails with bearer auth", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  Deno.env.set("ALERT_EMAIL_TO", "admin@example.com");
  Deno.env.set("ALERT_EMAIL_FROM", "alerts@landraceops.com");
  Deno.env.set("SITE_URL", "https://landraceops.com");

  const stub = installFetchStub({ id: "msg_abc123" }, 200);
  try {
    const result = await sendAlertEmail({
      conditionKey: "stripe_dispute_created",
      context: { count: 1 },
    });
    assertEquals(result?.id, "msg_abc123");
    assertEquals(stub.calls.length, 1);
    const req = stub.calls[0];
    assertEquals(req.url, "https://api.resend.com/emails");
    assertEquals(req.init.method, "POST");
    const headers = req.init.headers as Record<string, string>;
    assertEquals(headers["Authorization"], "Bearer re_test_123");
    assertEquals(headers["Content-Type"], "application/json");
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail subject is [landraceops] <key> firing", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  const stub = installFetchStub({ id: "msg_xyz" }, 200);
  try {
    await sendAlertEmail({
      conditionKey: "paid_run_failed",
      context: { count: 2 },
    });
    const body = JSON.parse(stub.calls[0].init.body as string);
    assertEquals(body.subject, "[landraceops] paid_run_failed firing");
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail html includes deep-link to /admin/alerts/<key>", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  Deno.env.set("SITE_URL", "https://landraceops.com");
  const stub = installFetchStub({ id: "msg_xyz" }, 200);
  try {
    await sendAlertEmail({
      conditionKey: "api_5xx_rate_high",
      context: { value: 5 },
    });
    const body = JSON.parse(stub.calls[0].init.body as string);
    assertStringIncludes(
      body.html,
      "https://landraceops.com/admin/alerts/api_5xx_rate_high",
    );
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail to defaults to admin@example.com when env unset", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  Deno.env.delete("ALERT_EMAIL_TO");
  const stub = installFetchStub({ id: "msg_xyz" }, 200);
  try {
    await sendAlertEmail({ conditionKey: "api_5xx_rate_high", context: {} });
    const body = JSON.parse(stub.calls[0].init.body as string);
    assertEquals(body.to, ["admin@example.com"]);
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail returns null + logs when RESEND_API_KEY missing", async () => {
  Deno.env.delete("RESEND_API_KEY");
  const stub = installFetchStub({ id: "ignored" }, 200);
  try {
    const result = await sendAlertEmail({
      conditionKey: "stripe_dispute_created",
      context: {},
    });
    assertEquals(result, null);
    assertEquals(stub.calls.length, 0); // never reached fetch
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail returns null on Resend non-2xx", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  const stub = installFetchStub({ message: "bad request" }, 400);
  try {
    const result = await sendAlertEmail({
      conditionKey: "stripe_dispute_created",
      context: {},
    });
    assertEquals(result, null);
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail tags include source=admin-alerts and condition=<key>", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  const stub = installFetchStub({ id: "msg_xyz" }, 200);
  try {
    await sendAlertEmail({ conditionKey: "paid_run_failed", context: {} });
    const body = JSON.parse(stub.calls[0].init.body as string);
    assertEquals(body.tags, [
      { name: "source", value: "admin-alerts" },
      { name: "condition", value: "paid_run_failed" },
    ]);
  } finally {
    stub.restore();
  }
});

Deno.test("sendAlertEmail HTML-escapes values in context payload", async () => {
  Deno.env.set("RESEND_API_KEY", "re_test_123");
  const stub = installFetchStub({ id: "msg_xyz" }, 200);
  try {
    await sendAlertEmail({
      conditionKey: "stripe_dispute_created",
      context: { note: "<script>alert(1)</script>" },
    });
    const body = JSON.parse(stub.calls[0].init.body as string);
    // The injected payload must not appear unescaped in the HTML body.
    const html: string = body.html;
    assertEquals(html.includes("<script>"), false);
    assertStringIncludes(html, "&lt;script&gt;");
  } finally {
    stub.restore();
  }
});
