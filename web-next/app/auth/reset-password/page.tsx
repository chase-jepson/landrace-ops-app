/**
 * /auth/reset-password — code-based password reset.
 *
 * Why no link consumption: Gmail and corporate link scanners pre-fetch
 * URLs in emails to render previews / scan for malware. That burns
 * Supabase's single-use recovery token before the user clicks. We
 * switched the email template to deliver a 6-digit OTP code instead;
 * scanners can't follow a code. The user pastes the code here along
 * with their email and a new password.
 */
import type { ReactElement } from "react";
import { ResetPasswordForm } from "./reset-password-form";

interface PageProps {
  searchParams: Promise<{ email?: string }>;
}

export default async function ResetPasswordPage({
  searchParams
}: PageProps): Promise<ReactElement> {
  const { email } = await searchParams;
  return (
    <div className="flex min-h-[50vh] items-center justify-center p-6">
      <div className="max-w-md w-full flex flex-col gap-6">
        <div className="text-center">
          <h1 className="text-xl font-semibold text-text-primary">Set a new password</h1>
          <p className="mt-2 text-sm text-text-muted">
            Enter the code we emailed you, then choose a new password.
          </p>
        </div>
        <ResetPasswordForm prefilledEmail={email ?? ""} />
      </div>
    </div>
  );
}
