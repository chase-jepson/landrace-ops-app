#!/usr/bin/env bash
# Fail if codegen output drifts from committed files. Used in CI.
# Source of truth: events/schema.yaml. If this script fails, the dev forgot to
# run `python scripts/codegen_events.py` after editing events/schema.yaml.
set -euo pipefail
python3 scripts/codegen_events.py
git diff --exit-code \
  web-next/lib/events.generated.ts \
  api/schemas/events.py \
  supabase/migrations/20260426000000_event_type_enum.sql \
  docs/events.md
