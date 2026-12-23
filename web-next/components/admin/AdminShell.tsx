// Phase 33-14 Task 2 — admin chrome wrapper.
//
// Phase 33.x option-A rewrite: admin navigation now lives inside the global
// SidebarNav as nested children of the "Admin" parent, AND the admin top
// bar (alerts pill + breadcrumbs) lives inside the global AppShell topbar
// via <AdminTopBarSlot />. AdminShell is now just a content wrapper that
// supplies the ToastProvider and a themed main region.
//
// userEmail is captured by the (admin)/admin/layout.tsx server gate (calls
// requireAdmin) and passed through; kept in the prop signature for API
// stability even though the email is no longer rendered here (the global
// UserMenu handles user identification).
"use client";

import { ToastProvider } from "./Toast";

export function AdminShell({
  userEmail: _userEmail,
  children,
}: {
  userEmail: string;
  children: React.ReactNode;
}) {
  return (
    <ToastProvider>
      <div className="flex min-h-full flex-col bg-bg-base text-text-primary">
        {children}
      </div>
    </ToastProvider>
  );
}
