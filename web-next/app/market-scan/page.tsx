import type { ReactElement } from "react";
import { requireFeature } from "@/lib/auth/require-feature";
import { MarketScanClient } from "./MarketScanClient";

export default async function MarketScanPage(): Promise<ReactElement> {
  await requireFeature("market_scan_enabled");
  return <MarketScanClient />;
}
