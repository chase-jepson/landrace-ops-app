#!/usr/bin/env bash
# Plan 33-18 Task 2 — admin bundle isolation guard wrapper.
#
# Runs the TypeScript guard via tsx from the repo root so paths inside the
# script (REPO_ROOT, WEB_NEXT) resolve consistently regardless of cwd.
#
# CI invokes this AFTER `npm run build` in web-next so the .next/static and
# .next/server trees exist for stage 2 sentinel grep. Source-graph stage 1
# runs unconditionally (no build required).
set -euo pipefail
cd "$(dirname "$0")/.."
exec npx --yes tsx scripts/assert_admin_isolation.ts
