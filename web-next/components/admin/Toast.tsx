// Phase 33-17 Task 1 — admin Toast primitive (UI-SPEC §Component 13).
//
// Lightweight ephemeral notification overlay used after admin destructive
// actions (refund, future flag toggles) succeed or fail.
// Auto-dismisses each toast after 4s. Stacked bottom-right at z-50.
//
// Mounted globally inside AdminShell so any nested page can call useToast()
// without wiring its own provider tree. Toasts MUST live inside the (admin)
// layout — the CI guard assert_admin_isolation.ts keeps this module out of
// the public client bundle by virtue of its components/admin/** location.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState
} from "react";

type ToastKind = "info" | "success" | "error";
interface ToastItem {
  id: string;
  kind: ToastKind;
  message: string;
}

const ToastContext = createContext<{
  push: (t: Omit<ToastItem, "id">) => void;
} | null>(null);

const AUTO_DISMISS_MS = 4000;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  // Track timers so we can clear them on unmount and avoid memory leaks if
  // many toasts queue up in rapid succession.
  const timersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  const push = useCallback((t: Omit<ToastItem, "id">) => {
    const id = Math.random().toString(36).slice(2);
    setItems((s) => [...s, { id, ...t }]);
    const handle = setTimeout(() => {
      setItems((s) => s.filter((x) => x.id !== id));
      timersRef.current.delete(id);
    }, AUTO_DISMISS_MS);
    timersRef.current.set(id, handle);
  }, []);

  useEffect(() => {
    // Capture current value for cleanup. Map is mutable across renders so
    // capturing the ref's current Map at effect-run time is what we want.
    const timers = timersRef.current;
    return () => {
      for (const handle of timers.values()) clearTimeout(handle);
      timers.clear();
    };
  }, []);

  return (
    <ToastContext.Provider value={{ push }}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-3"
        style={{ width: 360 }}
        role="region"
        aria-label="Notifications"
      >
        {items.map((t) => (
          <div
            key={t.id}
            className={
              "rounded-lg border px-4 py-3 text-sm shadow-lg " +
              (t.kind === "error"
                ? "border-red-800 bg-red-950 text-red-200"
                : t.kind === "success"
                  ? "border-emerald-800 bg-emerald-950 text-emerald-200"
                  : "border-border bg-bg-elevated text-text-primary")
            }
            role="alert"
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used under ToastProvider");
  return ctx;
}
