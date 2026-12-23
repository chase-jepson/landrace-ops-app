import type { ReactNode } from "react";
import { requireOrgAdmin } from "@/lib/operations-academy/org/auth";

export default async function ManageLayout({ children }: { children: ReactNode }) {
  const { org } = await requireOrgAdmin();

  return (
    <div className="flex flex-col gap-6 p-6">
      <header>
        <h1 className="text-xl font-semibold">{org.name}</h1>
      </header>
      {children}
    </div>
  );
}
