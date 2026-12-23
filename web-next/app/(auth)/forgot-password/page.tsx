import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Link } from "@/components/ui/link";
import { ForgotPasswordForm } from "./forgot-password-form";

export const metadata: Metadata = {
  title: "Reset your password"
};

export default function ForgotPasswordPage(): ReactElement {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold text-text-primary">Reset your password</h1>
        <p className="text-sm text-text-secondary">
          Enter the email tied to your account. We&apos;ll send you a link to set a new password.
        </p>
      </div>
      <ForgotPasswordForm />
      <p className="text-sm text-text-secondary">
        Remembered it?{" "}
        <Link href="/signin" variant="inline">Back to sign in</Link>
      </p>
    </div>
  );
}
