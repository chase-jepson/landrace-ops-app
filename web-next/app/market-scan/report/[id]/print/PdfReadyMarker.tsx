"use client";

import { useEffect, useState, type ReactElement } from "react";

/**
 * Sets `data-pdf-ready="true"` on its own element after first paint so
 * the Playwright PDF renderer (api/services/pdf/renderer.py) knows the
 * page is fully hydrated and safe to capture. Without this marker the
 * `page.pdf()` call would fire before client islands render and the
 * resulting PDF would show static-only fragments.
 */
export function PdfReadyMarker(): ReactElement {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // requestAnimationFrame wraps the next paint; a second nested frame
    // gives client islands one tick to settle (sticky bars, charts).
    const raf1 = requestAnimationFrame(() => {
      const raf2 = requestAnimationFrame(() => setReady(true));
      return () => cancelAnimationFrame(raf2);
    });
    return () => cancelAnimationFrame(raf1);
  }, []);
  return (
    <div
      data-pdf-ready={ready ? "true" : "false"}
      data-testid="pdf-ready-marker"
      style={{ position: "absolute", left: -10000 }}
      aria-hidden
    />
  );
}
