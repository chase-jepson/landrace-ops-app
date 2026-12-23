#!/usr/bin/env python3
"""Generate TS + Python + SQL + MD from events/schema.yaml (D-13).

Idempotent: re-running produces identical output.
CI diff check: scripts/codegen_events_diff.sh.

Migration timestamp note: Wave 1 burned the 20260424* slot for
schema_migrations records. This codegen targets 20260426000000_event_type_enum.sql
because the entire 20260424* range was already recorded as applied.
"""
from __future__ import annotations
import json
from pathlib import Path

import yaml  # PyYAML

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "events/schema.yaml"

TS_OUT    = ROOT / "web-next/lib/events.generated.ts"
SQL_OUT   = ROOT / "supabase/migrations/20260426000000_event_type_enum.sql"
DOCS_OUT  = ROOT / "docs/events.md"
# api/schemas/events.py target removed — the file had zero
# importers (api/telemetry.py uses a manual frozenset mirror; the JS path
# imports web-next/lib/events.generated.ts directly). If a future Python
# consumer needs the Pydantic models back, restore PY_OUT and gen_py.

HEADER_TS  = "// GENERATED FILE -- DO NOT EDIT. Source: events/schema.yaml"
HEADER_SQL = "-- GENERATED FILE -- DO NOT EDIT. Source: events/schema.yaml"


def load() -> dict:
    return yaml.safe_load(SCHEMA.read_text())


def gen_ts(schema: dict) -> str:
    types = sorted(schema["events"].keys())
    surfaces = schema["surfaces"]
    allow = sorted(schema["activity_feed_allowlist"])
    lines = [
        HEADER_TS,
        "import { z } from 'zod';",
        "",
        f"export const EVENT_TYPES = {json.dumps(types)} as const;",
        "export type EventType = (typeof EVENT_TYPES)[number];",
        "",
        f"export const SURFACES = {json.dumps(surfaces)} as const;",
        "export type Surface = (typeof SURFACES)[number];",
        "",
        f"export const ACTIVITY_FEED_ALLOWLIST = {json.dumps(allow)} as const;",
        "",
        "export const EventSchema = z.object({",
        "  event_type:  z.enum(EVENT_TYPES),",
        "  surface:     z.enum(SURFACES),",
        "  user_id:     z.string().uuid().nullable().optional(),",
        "  session_id:  z.string().uuid(),",
        "  occurred_at: z.string().datetime().optional(),",
        "  properties:  z.record(z.string(), z.unknown()).default({}),",
        "});",
        "export type EventInput = z.infer<typeof EventSchema>;",
        "",
        "export const PageViewSchema = z.object({",
        "  surface:     z.enum(SURFACES),",
        "  user_id:     z.string().uuid().nullable().optional(),",
        "  session_id:  z.string().uuid(),",
        "  route:       z.string().min(1),",
        "  referrer:    z.string().optional(),",
        "  utm_source:  z.string().optional(),",
        "  utm_medium:  z.string().optional(),",
        "  utm_campaign:z.string().optional(),",
        "  utm_term:    z.string().optional(),",
        "  utm_content: z.string().optional(),",
        "});",
        "export type PageViewInput = z.infer<typeof PageViewSchema>;",
    ]
    return "\n".join(lines) + "\n"


def gen_sql(schema: dict) -> str:
    types = sorted(schema["events"].keys())
    quoted = ", ".join(f"'{t}'" for t in types)
    body = f"""{HEADER_SQL}
-- Phase 33 -- event_type enum used as the CHECK target for events.event_type.
-- Adding: ALTER TYPE event_type_enum ADD VALUE IF NOT EXISTS '<new>';
-- Removing: bespoke migration (map old->new, rewrite CHECK).

BEGIN;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'event_type_enum') THEN
    CREATE TYPE public.event_type_enum AS ENUM ({quoted});
  END IF;
END $$;

-- Attach CHECK to events.event_type (deferred vs creating column of enum type --
-- keeps existing column shape stable; easier to extend via ADD VALUE).
ALTER TABLE public.events
  DROP CONSTRAINT IF EXISTS events_event_type_check;
ALTER TABLE public.events
  ADD CONSTRAINT events_event_type_check
  CHECK (event_type IN ({quoted}));

COMMIT;
"""
    return body


def gen_md(schema: dict) -> str:
    lines = [
        "# Events Reference (generated)",
        "",
        "> Regenerate with `python scripts/codegen_events.py`. Do NOT hand-edit.",
        "",
        f"**Surfaces:** {', '.join(schema['surfaces'])}",
        "",
        "## Activity-feed allowlist",
        "",
        ", ".join(f"`{e}`" for e in sorted(schema["activity_feed_allowlist"])),
        "",
        "## Event catalog",
        "",
    ]
    for name in sorted(schema["events"].keys()):
        meta = schema["events"][name]
        lines += [
            f"### `{name}`",
            "",
            f"- **Surfaces:** {', '.join(meta['surfaces'])}",
            f"- **Description:** {meta.get('description','')}",
            f"- **Required:** `{meta.get('required', {}) or '-'}`",
            f"- **Optional:** `{meta.get('optional', {}) or '-'}`",
            "",
        ]
    return "\n".join(lines) + "\n"


def main() -> None:
    schema = load()
    TS_OUT.parent.mkdir(parents=True, exist_ok=True)
    SQL_OUT.parent.mkdir(parents=True, exist_ok=True)
    DOCS_OUT.parent.mkdir(parents=True, exist_ok=True)

    TS_OUT.write_text(gen_ts(schema))
    SQL_OUT.write_text(gen_sql(schema))
    DOCS_OUT.write_text(gen_md(schema))
    print(f"wrote {TS_OUT.relative_to(ROOT)}")
    print(f"wrote {SQL_OUT.relative_to(ROOT)}")
    print(f"wrote {DOCS_OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
