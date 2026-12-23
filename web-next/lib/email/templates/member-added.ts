/**
 * Email sent when an admin adds a user with an existing account directly
 * to their org (no invite token, no acceptance step). The user is already
 * a member by the time this lands; the email is a notification.
 *
 * Styling mirrors the Supabase invite-user template: dark card forced via
 * `color-scheme: only light` + inline styles + Outlook.com [data-ogsc]
 * overrides, so the card stays dark whether the recipient's mail client
 * is light or dark.
 */

interface MemberAddedEmailParams {
  orgName: string;
  siteUrl: string;
}

export function buildMemberAddedEmail({
  orgName,
  siteUrl
}: MemberAddedEmailParams): { subject: string; html: string } {
  const safeOrg = escapeHtml(orgName);
  const academyUrl = `${siteUrl.replace(/\/$/, "")}/operations-academy`;

  const subject = `${orgName} added you to Landrace Ops`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="only light">
  <meta name="supported-color-schemes" content="only light">
  <title>${escapeHtml(subject)}</title>
  <style>
    [data-ogsc] .lo-card { background-color: #141416 !important; }
    [data-ogsc] .lo-text { color: #e5e7eb !important; }
    [data-ogsc] .lo-muted { color: #9ca3af !important; }
    [data-ogsc] .lo-divider { border-color: #27272a !important; }
    [data-ogsc] .lo-link { color: #6ee7b7 !important; }
    :root { color-scheme: only light; supported-color-schemes: only light; }
  </style>
</head>
<body style="margin:0;padding:24px;background-color:#0a0a0a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;margin:0 auto;">
    <tr>
      <td class="lo-card" style="background-color:#141416;border-radius:12px;padding:32px;">
        <h1 class="lo-text" style="margin:0;font-size:20px;font-weight:600;color:#f3f4f6;">Landrace Ops</h1>
        <p class="lo-muted" style="margin:4px 0 0;font-size:14px;color:#9ca3af;">Operations Academy</p>

        <hr class="lo-divider" style="border:none;border-top:1px solid #27272a;margin:24px 0;">

        <h2 class="lo-text" style="margin:0 0 12px;font-size:18px;font-weight:600;color:#f3f4f6;">You've been added to ${safeOrg}</h2>
        <p class="lo-text" style="margin:0 0 24px;font-size:14px;line-height:1.6;color:#e5e7eb;">
          Your manager added you to ${safeOrg} on Landrace Ops. Sign in with your existing account to start the courses they've assigned you.
        </p>

        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="background-color:#34d399;border-radius:8px;">
              <a href="${academyUrl}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;color:#0a0a0a;text-decoration:none;">Open Operations Academy</a>
            </td>
          </tr>
        </table>

        <hr class="lo-divider" style="border:none;border-top:1px solid #27272a;margin:24px 0;">

        <p class="lo-muted" style="margin:0;font-size:12px;color:#71717a;">
          If you weren't expecting this, contact your manager.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, html };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
