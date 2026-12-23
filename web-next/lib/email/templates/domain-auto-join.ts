/**
 * Confirmation email sent when the auth callback auto-joins a verified
 * user to an organization based on a verified email domain match
 * (Phase 30.1-04 OAR-07 + Phase 36 P5.1).
 *
 * The user signs in normally; the join happens silently server-side.
 * This email is the user-facing notification — it explains why they
 * are now a member and how to leave the org if the join was unintended.
 *
 * Styling mirrors `member-added.ts`: dark card forced via
 * `color-scheme: only light` + inline styles + Outlook.com [data-ogsc]
 * overrides, so the card stays dark whether the recipient's mail client
 * is light or dark.
 */

interface DomainAutoJoinEmailParams {
  orgName: string;
  emailDomain: string;
  siteUrl: string;
}

export function buildDomainAutoJoinEmail({
  orgName,
  emailDomain,
  siteUrl
}: DomainAutoJoinEmailParams): { subject: string; html: string } {
  const safeOrg = escapeHtml(orgName);
  const safeDomain = escapeHtml(emailDomain);
  const profileUrl = `${siteUrl.replace(/\/$/, "")}/profile`;

  const subject = `You've been added to ${orgName} on Landrace Ops`;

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
        <p class="lo-text" style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#e5e7eb;">
          Because your email is on the verified <strong>${safeDomain}</strong> domain, we automatically added you to ${safeOrg} on Landrace Ops. Your courses and team materials are ready when you sign in.
        </p>

        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          <tr>
            <td style="background-color:#34d399;border-radius:8px;">
              <a href="${profileUrl}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:600;color:#0a0a0a;text-decoration:none;">Open my profile</a>
            </td>
          </tr>
        </table>

        <hr class="lo-divider" style="border:none;border-top:1px solid #27272a;margin:24px 0;">

        <p class="lo-muted" style="margin:0;font-size:12px;color:#71717a;">
          If you didn't expect this, you can leave ${safeOrg} from your profile page at any time.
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
