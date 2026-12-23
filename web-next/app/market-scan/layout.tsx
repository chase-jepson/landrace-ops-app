import type { Metadata } from "next";
import type { ReactElement, ReactNode } from "react";

export const metadata: Metadata = {
  title: "Market Scan"
};

export default function MarketScanLayout({ children }: { children: ReactNode }): ReactElement {
  return <>{children}</>;
}
