/**
 * Direct Resend REST API client for transactional emails sent outside
 * Supabase's auth flows (e.g. "you've been added to {org}" notifications
 * for users who already have an account, where there is no Supabase auth
 * event to trigger the SMTP relay).
 *
 * Uses fetch against api.resend.com so we don't pull in the Resend SDK —
 * we already authenticate via the same RESEND_API_KEY that Supabase SMTP
 * uses, and the API surface we need is one POST.
 */

interface SendEmailParams {
  to: string;
  subject: string;
  html: string;
}

interface SendEmailResult {
  ok: boolean;
  error?: string;
}

// Default From address mirrors the verified sender used by Phase 32
// transactional flows. Override via RESEND_FROM_EMAIL when a specific
// surface needs a different sender identity.
const DEFAULT_FROM = "compare@landraceops.com";

function fromAddress(): string {
  const fromEmail = process.env.RESEND_FROM_EMAIL ?? DEFAULT_FROM;
  return `Landrace Ops <${fromEmail}>`;
}

export async function sendBrandedEmail({
  to,
  subject,
  html
}: SendEmailParams): Promise<SendEmailResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return {
      ok: false,
      error: "RESEND_API_KEY not configured"
    };
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: fromAddress(),
        to: [to],
        subject,
        html
      })
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return { ok: false, error: `Resend ${res.status}: ${body.slice(0, 200)}` };
    }

    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "send failed" };
  }
}
