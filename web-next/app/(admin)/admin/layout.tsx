// Phase 33-14 Task 1 — admin route group layout.
//
// The (admin) route group is URL-transparent: this layout applies to every
// /admin/** path without affecting the URL. requireAdmin() runs server-side
// FIRST and throws notFound() (404, not 403) for non-admins per ROADMAP SC #1.
//
// runtime = "nodejs" because this layout (and every nested admin page) MUST
// stay off the edge runtime. The CI guard `assert_admin_isolation.ts` keeps
// admin-only code out of the public client bundle (SC #14); this layout is
// the single mount point that wraps the admin shell.

import { requireAdmin } from "@/lib/admin/auth";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function AdminLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const user = await requireAdmin();
  return <AdminShell userEmail={user.email ?? ""}>{children}</AdminShell>;
}
