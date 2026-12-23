// Phase 33-16 Task 1 — URL-param-backed filter controls.
//
// SP-6: filter values serialize to URL params so admin views are
// bookmarkable and shareable. A field can be free-text, a date input, or a
// fixed select. Pressing "Apply" pushes the assembled query string;
// clicking the small × on a populated chip clears that field immediately
// (without waiting for Apply) so users can revoke a filter without losing
// the others.
//
// "use client" because router.push + local input state require client
// runtime. Lives under web-next/components/admin/* so the isolation guard
// keeps it out of the public bundle (SC #14).
"use client";

import type { ReactElement } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";

export interface FilterField {
  key: string;
  label: string;
  type: "text" | "date" | "select";
  options?: { value: string; label: string }[];
  placeholder?: string;
}

export function FilterChips({
  fields,
  basePath
}: {
  fields: FilterField[];
  basePath: string;
}): ReactElement {
  const router = useRouter();
  const params = useSearchParams();
  const [local, setLocal] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const f of fields) out[f.key] = params.get(f.key) ?? "";
    return out;
  });

  function apply(): void {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries(local)) {
      if (v) u.set(k, v);
    }
    router.push(`${basePath}${u.toString() ? "?" + u.toString() : ""}`);
  }

  function clearField(key: string): void {
    setLocal((s) => ({ ...s, [key]: "" }));
    const u = new URLSearchParams(params.toString());
    u.delete(key);
    router.push(`${basePath}${u.toString() ? "?" + u.toString() : ""}`);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {fields.map((f) => (
        <div
          key={f.key}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-bg-elevated px-2 py-1"
        >
          <label className="font-mono text-[10px] uppercase text-text-muted">
            {f.label}
          </label>
          {f.type === "select" ? (
            <select
              value={local[f.key] ?? ""}
              onChange={(e) => setLocal({ ...local, [f.key]: e.target.value })}
              className="bg-transparent text-xs text-text-primary focus:outline-none"
            >
              <option value="">any</option>
              {f.options?.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              type={f.type}
              value={local[f.key] ?? ""}
              placeholder={f.placeholder}
              onChange={(e) => setLocal({ ...local, [f.key]: e.target.value })}
              className="w-28 bg-transparent text-xs text-text-primary focus:outline-none"
            />
          )}
          {local[f.key] ? (
            <button
              type="button"
              onClick={() => clearField(f.key)}
              aria-label={`Clear ${f.label}`}
              className="text-text-muted hover:text-text-primary"
            >
              ×
            </button>
          ) : null}
        </div>
      ))}
      <button
        type="button"
        onClick={apply}
        className="rounded-md bg-emerald-500 px-3 py-1 text-xs font-medium text-neutral-950 hover:bg-emerald-400"
      >
        Apply
      </button>
    </div>
  );
}
