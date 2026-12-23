// Resend transactional email wrapper for the admin-alerts Edge Function.
//
// Reuses Phase 30's Resend account + verified `landraceops.com` SPF/DKIM —
// no new sender domain registration. RESEND_API_KEY lands in the Function
// runtime via Supabase Vault (provisioned in 33-13).
//
// Discipline: never log the API key. On non-2xx, log status + response body
// only — caller still sees `null` and decides whether to retry next tick.

export interface AlertEmail {
  conditionKey: string;
  context: Record<string, unknown>;
}

const RESEND_URL = "https://api.resend.com/emails";

export async function sendAlertEmail(
  a: AlertEmail,
): Promise<{ id: string } | null> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  if (!apiKey) {
    console.error("RESEND_API_KEY missing — skipping email send");
    return null;
  }
  const to = Deno.env.get("ALERT_EMAIL_TO") ?? "admin@example.com";
  const from = Deno.env.get("ALERT_EMAIL_FROM") ?? "alerts@landraceops.com";
  const site = Deno.env.get("SITE_URL") ?? "https://landraceops.com";
  const deepLink = `${site}/admin/alerts/${encodeURIComponent(a.conditionKey)}`;

  const subject = `[landraceops] ${a.conditionKey} firing`;
  const escapedContext = escapeHtml(JSON.stringify(a.context, null, 2));
  const html = [
    "<p>Alert condition <strong>",
    escapeHtml(a.conditionKey),
    "</strong> is firing.</p>",
    '<pre style="font-family: ui-monospace, monospace; background:#f4f4f4; padding:12px; border-radius:6px;">',
    escapedContext,
    "</pre>",
    `<p><a href="${deepLink}">Open in admin dashboard</a></p>`,
  ].join("");

  let res: Response;
  try {
    res = await fetch(RESEND_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        html,
        tags: [
          { name: "source", value: "admin-alerts" },
          { name: "condition", value: a.conditionKey },
        ],
      }),
    });
  } catch (err) {
    console.error("Resend network error:", err);
    return null;
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error(`Resend non-2xx ${res.status}: ${body}`);
    return null;
  }
  try {
    const payload = await res.json();
    return payload as { id: string };
  } catch (err) {
    console.error("Resend bad json:", err);
    return null;
  }
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
