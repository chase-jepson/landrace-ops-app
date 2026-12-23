import type { ReactElement } from "react";
import { requireAdmin } from "@/lib/admin/auth";
import { RevenueClient } from "./RevenueClient";

export default async function RevenuePage(): Promise<ReactElement> {
  await requireAdmin();
  return <RevenueClient />;
}
