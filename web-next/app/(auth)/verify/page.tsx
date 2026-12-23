import type { Metadata } from "next";
import type { ReactElement } from "react";
import { Link } from "@/components/ui/link";

export const metadata: Metadata = {
  title: "Verify email"
};

export default function VerifyPage(): ReactElement {
  return (
    <div className="space-y-6 text-center">
      <h1 className="text-xl font-semibold text-text-primary">Check your email</h1>
      <p className="text-sm text-text-secondary">
        We sent you a confirmation link. Click it to finish creating your
        account, you&apos;ll be redirected back here automatically.
      </p>
      <p className="text-sm text-text-secondary">
        Wrong email?{" "}
        <Link href="/signup" variant="inline">Start over</Link>
      </p>
    </div>
  );
}
