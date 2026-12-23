"use client";

import { Toaster as SonnerToaster, toast, type ToasterProps } from "sonner";
import type { ReactElement } from "react";

export { toast };

export function Toaster(props: ToasterProps): ReactElement {
  return (
    <SonnerToaster
      position="bottom-right"
      className="z-[var(--z-toast)]"
      toastOptions={{
        style: {
          background: "var(--bg-elevated)",
          border: "1px solid var(--border)",
          color: "var(--text-primary)",
          borderRadius: "var(--radius-card)",
          boxShadow: "var(--shadow-card)"
        },
        className: "font-sans text-sm"
      }}
      // Sonner default closeButton renders ~16px and trips WCAG 2.5.5 target
      // size. We rely on auto-dismiss; if a future toast needs an explicit
      // close, pass closeButton with a custom 44x44 trigger.
      closeButton={false}
      {...props}
    />
  );
}
