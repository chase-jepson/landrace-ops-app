"use client";

import { useCallback, useEffect, useRef, useState, type ReactElement } from "react";
import Link from "next/link";
import { BookOpen, Check, Loader2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { saveWorkbookResponse } from "@/lib/training/workbook-actions";
import type {
  WorkbookPrompt,
  WorkbookResponseValue
} from "@/lib/training/workbook-queries";

interface WorkbookFormProps {
  prompts: WorkbookPrompt[];
  initialResponses: Record<string, WorkbookResponseValue>;
  signedIn: boolean;
  courseSlug: string;
}

type SaveState = "idle" | "saving" | "saved" | "error";

const AUTOSAVE_DEBOUNCE_MS = 800;

export function WorkbookForm({
  prompts,
  initialResponses,
  signedIn,
  courseSlug
}: WorkbookFormProps): ReactElement {
  const [responses, setResponses] = useState<Record<string, WorkbookResponseValue>>(
    initialResponses
  );
  const [saveStateByPrompt, setSaveStateByPrompt] = useState<Record<string, SaveState>>({});
  const debounceTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // Cleanup any pending timers on unmount. Snapshot the ref into a local
  // so the cleanup uses the timer map present at effect-setup time.
  useEffect(() => {
    const timers = debounceTimers.current;
    return () => {
      for (const t of Object.values(timers)) clearTimeout(t);
    };
  }, []);

  const persist = useCallback(
    async (promptId: string, value: WorkbookResponseValue) => {
      if (!signedIn) return;
      setSaveStateByPrompt((s) => ({ ...s, [promptId]: "saving" }));
      const result = await saveWorkbookResponse({ promptId, response: value });
      setSaveStateByPrompt((s) => ({
        ...s,
        [promptId]: result.ok ? "saved" : "error"
      }));
      if (result.ok) {
        setTimeout(() => {
          setSaveStateByPrompt((s) => {
            if (s[promptId] !== "saved") return s;
            const next = { ...s };
            delete next[promptId];
            return next;
          });
        }, 1500);
      }
    },
    [signedIn]
  );

  const updateResponse = useCallback(
    (promptId: string, value: WorkbookResponseValue, debounce: boolean) => {
      setResponses((prev) => ({ ...prev, [promptId]: value }));
      if (debounceTimers.current[promptId]) {
        clearTimeout(debounceTimers.current[promptId]);
      }
      if (debounce) {
        debounceTimers.current[promptId] = setTimeout(() => {
          void persist(promptId, value);
        }, AUTOSAVE_DEBOUNCE_MS);
      } else {
        void persist(promptId, value);
      }
    },
    [persist]
  );

  return (
    <aside
      aria-label="Workbook"
      className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-border bg-bg-elevated p-5"
    >
      <header className="flex items-center gap-2">
        <BookOpen className="h-4 w-4 text-mint" aria-hidden />
        <h2 className="text-[11px] font-medium uppercase tracking-[0.18em] text-mint">
          Workbook
        </h2>
      </header>

      {!signedIn && (
        <div className="rounded-[var(--radius-card)] border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-300">
          <Link href="/auth/sign-in" className="font-medium underline">
            Sign in
          </Link>{" "}
          to save your workbook answers and export them at the end of the course.
        </div>
      )}

      <ol className="flex flex-col gap-6">
        {prompts.map((prompt) => (
          <li key={prompt.id} className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium leading-snug text-text-primary">
                {prompt.promptMd}
              </p>
              <SaveStatePill state={saveStateByPrompt[prompt.id]} />
            </div>
            {prompt.helperMd && (
              <p className="text-xs leading-relaxed text-text-muted">
                {prompt.helperMd}
              </p>
            )}
            <PromptField
              prompt={prompt}
              value={responses[prompt.id]}
              onChange={(value, debounce) => updateResponse(prompt.id, value, debounce)}
            />
          </li>
        ))}
      </ol>

      {signedIn && (
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <Link
            href={`/operations-academy/${courseSlug}/workbook`}
            className="inline-flex items-center justify-center gap-1.5 rounded-[var(--radius-pill)] border border-border bg-bg-base px-4 py-2 text-xs font-medium text-text-primary transition hover:border-border-active"
          >
            View full workbook
          </Link>
        </div>
      )}
    </aside>
  );
}

function SaveStatePill({ state }: { state: SaveState | undefined }): ReactElement | null {
  if (!state || state === "idle") return null;
  if (state === "saving") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-text-muted">
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
        Saving
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-mint">
        <Check className="h-3 w-3" aria-hidden />
        Saved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-red-400">
      <AlertCircle className="h-3 w-3" aria-hidden />
      Retry
    </span>
  );
}

interface PromptFieldProps {
  prompt: WorkbookPrompt;
  value: WorkbookResponseValue | undefined;
  onChange: (value: WorkbookResponseValue, debounce: boolean) => void;
}

function PromptField({ prompt, value, onChange }: PromptFieldProps): ReactElement {
  if (prompt.promptType === "text_long") {
    const current = value?.kind === "text" ? value.value : "";
    return (
      <textarea
        rows={4}
        className="w-full resize-y rounded-[var(--radius-card)] border border-border bg-bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-mint focus:outline-none"
        placeholder="Your answer"
        value={current}
        onChange={(e) => onChange({ kind: "text", value: e.target.value }, true)}
        onBlur={(e) => onChange({ kind: "text", value: e.target.value }, false)}
      />
    );
  }
  if (prompt.promptType === "text_short") {
    const current = value?.kind === "text" ? value.value : "";
    return (
      <input
        type="text"
        className="w-full rounded-[var(--radius-card)] border border-border bg-bg-base px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:border-mint focus:outline-none"
        placeholder="Your answer"
        value={current}
        onChange={(e) => onChange({ kind: "text", value: e.target.value }, true)}
        onBlur={(e) => onChange({ kind: "text", value: e.target.value }, false)}
      />
    );
  }
  if (prompt.promptType === "multi_select") {
    const current = value?.kind === "multi" ? value.value : [];
    return (
      <div className="flex flex-col gap-2">
        {(prompt.options ?? []).map((option) => {
          const checked = current.includes(option);
          return (
            <label
              key={option}
              className={cn(
                "flex cursor-pointer items-start gap-2 rounded-[var(--radius-card)] border px-3 py-2 text-sm transition",
                checked
                  ? "border-mint bg-mint/10 text-text-primary"
                  : "border-border bg-bg-base text-text-secondary hover:border-border-active"
              )}
            >
              <input
                type="checkbox"
                className="mt-1 h-3.5 w-3.5 accent-mint"
                checked={checked}
                onChange={(e) => {
                  const next = e.target.checked
                    ? [...current, option]
                    : current.filter((o) => o !== option);
                  onChange({ kind: "multi", value: next }, false);
                }}
              />
              <span>{option}</span>
            </label>
          );
        })}
      </div>
    );
  }
  if (prompt.promptType === "scale_1_5") {
    const current = value?.kind === "scale" ? value.value : 0;
    return (
      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((n) => {
          const selected = n === current;
          return (
            <button
              key={n}
              type="button"
              onClick={() => onChange({ kind: "scale", value: n }, false)}
              aria-label={`Rate ${n} of 5`}
              aria-pressed={selected}
              className={cn(
                "h-9 flex-1 rounded-[var(--radius-card)] border text-sm font-medium tabular-nums transition",
                selected
                  ? "border-mint bg-mint text-bg-base"
                  : "border-border bg-bg-base text-text-secondary hover:border-border-active"
              )}
            >
              {n}
            </button>
          );
        })}
      </div>
    );
  }
  return <p className="text-xs text-text-muted">Unsupported prompt type</p>;
}
