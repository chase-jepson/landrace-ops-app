"use client";

import dynamic from "next/dynamic";
import type { ReactElement } from "react";
import type { ScoredDot } from "@/lib/homepage/scored-dispensaries";

// Leaflet touches `window` at import time, so the map must be client-only
// (ssr: false). page.tsx is a server component, so this thin client wrapper
// owns the dynamic import and is what gets passed into the act's media slot.
const HomepageMap = dynamic(
  () => import("@/components/homepage/homepage-map").then((m) => m.HomepageMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center text-sm text-text-muted">
        Loading map…
      </div>
    ),
  }
);

interface HomepageMapEmbedProps {
  dots: ScoredDot[];
  center: [number, number];
  zoom: number;
}

export function HomepageMapEmbed(props: HomepageMapEmbedProps): ReactElement {
  return <HomepageMap {...props} />;
}
