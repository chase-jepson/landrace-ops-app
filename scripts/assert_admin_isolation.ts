#!/usr/bin/env node
// scripts/assert_admin_isolation.ts
// Phase 33 SC #14 -- fail if admin-only code leaks into the public client bundle.
//
// Two-stage check:
//   1. SOURCE-LEVEL transitive import tracer (always runs):
//      Scans every "use client" module in web-next/ and walks its import graph.
//      Fails if any reachable module lives under web-next/lib/admin/** or
//      web-next/app/(admin)/** or pulls from recharts.
//   2. BUILD-LEVEL sentinel-string grep (skipped if .next absent):
//      Scans .next/static/chunks/*.js for admin-only sentinel strings/regexes.
//
// The (admin) route group does not exist yet (Plan 33-14 creates it).
// Until then, stage 1 simply has fewer paths to disqualify -- guard remains armed.
//
// Run: npx tsx scripts/assert_admin_isolation.ts
// CI:  exits 1 on any violation, 0 on clean tree.

import {
  readdirSync,
  readFileSync,
  existsSync,
  statSync,
} from "node:fs";
import { dirname, join, resolve, relative, sep } from "node:path";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const REPO_ROOT = resolve(__dirname, "..");
const WEB_NEXT  = join(REPO_ROOT, "web-next");

// Source roots considered the "public" client surface. Every "use client"
// module reachable from these directories is graph-walked.
const SOURCE_ROOTS = [
  join(WEB_NEXT, "app"),
  join(WEB_NEXT, "components"),
  join(WEB_NEXT, "lib"),
  join(WEB_NEXT, "src"),
];

// Modules forbidden inside the public client graph (absolute paths or prefixes).
// The (admin) route group is intentionally listed even though it doesn't exist
// yet -- once Plan 33-14 lands, the guard is armed without code changes here.
const FORBIDDEN_PREFIXES = [
  join(WEB_NEXT, "lib", "admin"),
  join(WEB_NEXT, "app", "(admin)"),
];

// Trees that are themselves admin-only -- "use client" files inside these
// directories are NOT public client entrypoints. They will be code-split into
// admin-only chunks by Next.js. Listed alongside FORBIDDEN_PREFIXES so admin
// client components can import freely within the admin tree.
const ADMIN_ENTRYPOINT_PREFIXES = [
  join(WEB_NEXT, "lib", "admin"),
  join(WEB_NEXT, "app", "admin"),    // legacy pre-33-14 admin tree
  join(WEB_NEXT, "app", "(admin)"),  // post-33-14 route group
  join(WEB_NEXT, "components", "admin"),
];

// Bare-import package names forbidden in the public client graph.
const FORBIDDEN_PACKAGES = ["recharts"];

// Source-tree directories never traversed.
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".open-next",
  ".turbo",
  "dist",
  "build",
  "__tests__",
  "tests",
  "test",
  "playwright",
]);

// File extensions considered as TS/JS source.
const SRC_EXTS = [".tsx", ".ts", ".jsx", ".js", ".mts", ".cts", ".mjs", ".cjs"];

// Build-time sentinel grep targets (stage 2).
// Plan 33-18 Task 2 expands this list to cover the full FORBIDDEN_IN_PUBLIC
// surface called out in the plan: AdminShell / AdminSidebar / JsonDiffDrawer
// MUST never appear in a public chunk. recharts is enforced at the bare-import
// level by FORBIDDEN_PACKAGES above, but we ALSO sentinel-grep "recharts"
// against the build to catch transitive shipping in case bundler tree-shaking
// reshuffles module names.
const CHUNK_DIR = join(WEB_NEXT, ".next", "static", "chunks");
// Note (Phase 33.x option-A, 2026-04-26): `alert_conditions_state` and
// `admin_activity_feed` were previously listed as sentinels to keep admin
// schema names out of the public bundle. The redesign moves the AlertsPill
// (and only the AlertsPill) into the global topbar so admins see firing
// alerts from any page. RLS on alert_conditions_state still gates row
// access; the table-name leaking to anonymous visitors is acceptable. The
// sentinels for AdminShell / JsonDiffDrawer / RUBRIC_WEIGHTS / auth hook
// remain — those would indicate a genuine UI/code leak.
const SENTINELS: Array<string | RegExp> = [
  "RUBRIC_WEIGHTS",            // admin-only scoring config
  "custom_access_token_hook",  // admin-only auth symbol
  "AdminShell",                // top-level admin layout component
  "AdminSidebar",              // admin sidebar component (deleted but kept as a guard)
  "JsonDiffDrawer",            // admin audit-log diff drawer
  /from\s+["']@\/lib\/admin\//,// any import from lib/admin/
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    if (SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    let st;
    try {
      st = statSync(path);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      walk(path, out);
    } else if (SRC_EXTS.some((e) => path.endsWith(e))) {
      out.push(path);
    }
  }
  return out;
}

function isUseClient(body: string): boolean {
  // First non-comment, non-blank line must be "use client" directive.
  // Cheap heuristic: scan first 10 lines and look for the literal directive
  // (matches React/Next convention).
  const head = body.split(/\r?\n/, 10).join("\n");
  return /^\s*["']use client["']\s*;?\s*$/m.test(head);
}

const IMPORT_RE = [
  // import ... from "x"   /   import "x"
  /(?:^|\n)\s*import\s+(?:[^"';]+?\s+from\s+)?["']([^"']+)["']/g,
  // export ... from "x"
  /(?:^|\n)\s*export\s+[^"';]+?\s+from\s+["']([^"']+)["']/g,
  // dynamic import("x")
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
];

function collectImports(body: string): string[] {
  const found = new Set<string>();
  for (const re of IMPORT_RE) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(body)) !== null) {
      found.add(m[1]);
    }
  }
  return [...found];
}

function tryResolve(spec: string, fromFile: string): string | null {
  // Returns absolute path of the resolved source file, or null if it's
  // a bare package (not in our source tree) or unresolvable.

  // Bare package import
  if (!spec.startsWith(".") && !spec.startsWith("@/") && !spec.startsWith("/")) {
    return null;
  }

  let base: string;
  if (spec.startsWith("@/")) {
    base = join(WEB_NEXT, spec.slice(2));
  } else if (spec.startsWith("/")) {
    base = join(REPO_ROOT, spec);
  } else {
    base = resolve(dirname(fromFile), spec);
  }

  // Try as-is, then with each extension, then index.<ext>.
  const candidates = [
    base,
    ...SRC_EXTS.map((e) => base + e),
    ...SRC_EXTS.map((e) => join(base, "index" + e)),
  ];
  for (const c of candidates) {
    if (existsSync(c)) {
      try {
        if (statSync(c).isFile()) return c;
      } catch {
        // ignore
      }
    }
  }
  return null;
}

function isUnderForbiddenPath(path: string): boolean {
  for (const prefix of FORBIDDEN_PREFIXES) {
    const rel = relative(prefix, path);
    if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) return true;
    if (path === prefix) return true;
  }
  return false;
}

function isUnderAdminEntrypoint(path: string): boolean {
  for (const prefix of ADMIN_ENTRYPOINT_PREFIXES) {
    const rel = relative(prefix, path);
    if (rel && !rel.startsWith("..") && !rel.startsWith(sep)) return true;
    if (path === prefix) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Stage 1: source-level import tracer
// ---------------------------------------------------------------------------

interface Violation {
  client: string;
  importedPath: string;
  reason: string;
  chain: string[];
}

function traceClientGraph(): Violation[] {
  const allFiles: string[] = [];
  for (const root of SOURCE_ROOTS) {
    if (existsSync(root)) walk(root, allFiles);
  }

  const violations: Violation[] = [];
  const visited = new Map<string, string[]>(); // path -> chain when first visited

  // BFS from each "use client" entrypoint that is NOT itself an admin module.
  // Admin "use client" components are expected to live in admin chunks; the
  // leak we are guarding against is *public* client modules pulling admin code
  // into public chunks.
  const clientEntries: string[] = [];
  for (const f of allFiles) {
    let body: string;
    try {
      body = readFileSync(f, "utf8");
    } catch {
      continue;
    }
    if (!isUseClient(body)) continue;
    if (isUnderAdminEntrypoint(f)) continue;
    clientEntries.push(f);
  }

  for (const entry of clientEntries) {
    const queue: Array<{ path: string; chain: string[] }> = [
      { path: entry, chain: [entry] },
    ];
    while (queue.length) {
      const { path, chain } = queue.shift()!;
      if (visited.has(path)) continue;
      visited.set(path, chain);

      let body: string;
      try {
        body = readFileSync(path, "utf8");
      } catch {
        continue;
      }

      const imports = collectImports(body);
      for (const spec of imports) {
        // Bare-package check (recharts etc.)
        const isBare =
          !spec.startsWith(".") && !spec.startsWith("@/") && !spec.startsWith("/");
        if (isBare) {
          const root = spec.startsWith("@")
            ? spec.split("/").slice(0, 2).join("/")
            : spec.split("/")[0];
          if (FORBIDDEN_PACKAGES.includes(root)) {
            violations.push({
              client: entry,
              importedPath: spec,
              reason: `forbidden package "${root}" in client graph`,
              chain: [...chain, `<bare:${spec}>`],
            });
          }
          continue;
        }

        const resolved = tryResolve(spec, path);
        if (!resolved) continue;

        if (isUnderForbiddenPath(resolved)) {
          violations.push({
            client: entry,
            importedPath: relative(REPO_ROOT, resolved),
            reason: "imports from forbidden admin-only path",
            chain: [...chain, resolved],
          });
          continue;
        }

        if (!visited.has(resolved)) {
          queue.push({ path: resolved, chain: [...chain, resolved] });
        }
      }
    }
  }

  return violations;
}

// ---------------------------------------------------------------------------
// Stage 2: build-level sentinel grep
// ---------------------------------------------------------------------------

interface SentinelHit {
  file: string;
  match: string;
}

function scanBundleSentinels(): SentinelHit[] {
  if (!existsSync(CHUNK_DIR)) {
    console.warn(
      `assert_admin_isolation: ${relative(REPO_ROOT, CHUNK_DIR)} missing -- skip sentinel grep (run \`next build\` to enable).`,
    );
    return [];
  }

  const hits: SentinelHit[] = [];
  const files = readdirSync(CHUNK_DIR).filter((f) => f.endsWith(".js"));
  for (const file of files) {
    const path = join(CHUNK_DIR, file);
    const body = readFileSync(path, "utf8");
    for (const s of SENTINELS) {
      const matched =
        typeof s === "string" ? body.includes(s) : s.test(body);
      if (matched) {
        hits.push({ file, match: String(s) });
      }
    }
  }
  console.log(
    `assert_admin_isolation: scanned ${files.length} build chunks for sentinel strings.`,
  );
  return hits;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main(): void {
  let failed = false;

  // Stage 1
  const violations = traceClientGraph();
  if (violations.length) {
    failed = true;
    console.error("ADMIN BUNDLE LEAK (source-level import graph):");
    for (const v of violations) {
      console.error(`  client: ${relative(REPO_ROOT, v.client)}`);
      console.error(`    -> ${v.importedPath}`);
      console.error(`    reason: ${v.reason}`);
      console.error(
        `    chain:\n      ${v.chain.map((p) => relative(REPO_ROOT, p)).join("\n      -> ")}`,
      );
    }
  } else {
    console.log("assert_admin_isolation: client graph clean (no admin leaks).");
  }

  // Stage 2
  const hits = scanBundleSentinels();
  if (hits.length) {
    failed = true;
    console.error("ADMIN BUNDLE LEAK (build-level sentinel grep):");
    for (const h of hits) {
      console.error(`  ${h.file}: matched ${h.match}`);
    }
  }

  if (failed) process.exit(1);
}

main();
