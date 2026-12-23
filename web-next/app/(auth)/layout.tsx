import type { ReactElement, ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }): ReactElement {
  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-sm bg-bg-elevated border border-border rounded-[var(--radius-card)] p-8 shadow-[var(--shadow-card)]">
        {children}
      </div>
    </div>
  );
}
