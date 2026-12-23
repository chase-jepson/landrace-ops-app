#!/usr/bin/env python3
"""Static check: the dispensaries PII column allowlist in supabase/migrations/
matches scripts/dispensaries-pii-allowlist.json exactly.

This guards against silent PII leaks introduced by adding a new column to
the public.dispensaries GRANT SELECT block without an intentional update to
the canonical allowlist (and vice versa).

Static-parser approach (no DB connection needed in CI):
  1. Walk supabase/migrations/*.sql in lexicographic order.
  2. Find every `grant select (<columns>) on public.dispensaries to anon[, authenticated]`
     statement (case-insensitive, multi-line).
  3. The LAST such statement wins (later migrations override earlier ones in
     apply order).
  4. Also detect `revoke select (<columns>) on public.dispensaries from
     anon[, authenticated]` statements after the latest GRANT and subtract
     those columns. (None today, but the parser tolerates the pattern in
     case a future migration tightens the allowlist further.)
  5. Compare the resulting effective column set against the JSON allowlist.
     Exit non-zero with an actionable diff if they differ.

Limitations (documented):
  - This is a migration-file diff, not a live pg_attribute / pg_grants diff.
    A grant applied directly via the Supabase dashboard SQL editor is NOT
    visible to this check. Drift between prod and the migration tree is
    not detected. For a runtime check, point a periodic job at the prod
    DB and query information_schema.column_privileges directly.
  - The parser assumes `grant select (...)` syntax (column-level grants on
    a comma-separated column list). It does NOT handle table-level
    `grant select on public.dispensaries to anon` (no column list) since
    that would mean every column is exposed and is itself a security
    regression worth a separate explicit check.
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = ROOT / "supabase" / "migrations"
ALLOWLIST_JSON = ROOT / "scripts" / "dispensaries-pii-allowlist.json"

# Match: grant select ( col1, col2, ... ) on public.dispensaries to anon[, authenticated];
# Spanning multiple lines, case-insensitive, lenient on whitespace.
GRANT_RE = re.compile(
    r"""
    \bgrant \s+ select \s* \(
        (?P<cols>[^)]+)
    \)
    \s* on \s+ (?:public\.)? dispensaries
    \s+ to \s+ (?P<roles>[^;]+) ;
    """,
    re.IGNORECASE | re.VERBOSE | re.DOTALL,
)

# Match: grant select on public.dispensaries to anon[, ...]; (no column list).
# Treated as a regression because it grants all columns including PII.
GRANT_TABLE_WIDE_RE = re.compile(
    r"""
    \bgrant \s+ select \s+
        on \s+ (?:public\.)? dispensaries
        \s+ to \s+ (?P<roles>[^;]+) ;
    """,
    re.IGNORECASE | re.VERBOSE | re.DOTALL,
)

# Match: revoke select ( col1, ... ) on public.dispensaries from anon[, ...];
REVOKE_COLS_RE = re.compile(
    r"""
    \brevoke \s+ select \s* \(
        (?P<cols>[^)]+)
    \)
    \s* on \s+ (?:public\.)? dispensaries
    \s+ from \s+ (?P<roles>[^;]+) ;
    """,
    re.IGNORECASE | re.VERBOSE | re.DOTALL,
)

PUBLIC_ROLES = {"anon", "authenticated"}


def parse_columns(blob: str) -> list[str]:
    """Split a comma-separated SQL column list into bare lowercase names."""
    return [c.strip().strip('"').lower() for c in blob.split(",") if c.strip()]


def parse_roles(blob: str) -> set[str]:
    """Split a comma-separated SQL role list into a lowercase set."""
    return {r.strip().lower() for r in blob.split(",") if r.strip()}


def strip_sql_comments(sql: str) -> str:
    """Remove `--` line comments and `/* */` block comments before parsing.

    Without this, the regex would match GRANT statements quoted inside doc
    comments (e.g. the convention header in
    20260503040000_dispensaries_pii_allowlist_convention.sql).
    """
    no_block = re.sub(r"/\*.*?\*/", "", sql, flags=re.DOTALL)
    no_line = re.sub(r"--[^\n]*", "", no_block)
    return no_line


def find_effective_allowlist(migrations_dir: Path) -> tuple[set[str], list[str]]:
    """Walk migrations in apply order. Return (effective_allowlist, log).

    - Apply order = lexicographic sort of *.sql filenames (matches Supabase
      CLI behavior).
    - Latest column-level GRANT to a public role wins; the previous one is
      replaced wholesale (because the migration also issues a REVOKE
      first, per the 20260429100000 pattern).
    - Any column-level REVOKE on the same roles AFTER the latest GRANT
      subtracts from the set.
    - A table-wide GRANT to a public role is treated as a fatal error
      because it implies every column (including PII) is exposed.
    """
    log: list[str] = []
    sql_files = sorted(migrations_dir.glob("*.sql"))

    latest_grant_cols: set[str] | None = None
    latest_grant_file: str | None = None
    post_grant_revokes: set[str] = set()

    for path in sql_files:
        raw = path.read_text(encoding="utf-8")
        sql = strip_sql_comments(raw)

        # Detect regression: table-wide grant to a public role.
        for m in GRANT_TABLE_WIDE_RE.finditer(sql):
            roles = parse_roles(m.group("roles"))
            if roles & PUBLIC_ROLES:
                raise SystemExit(
                    f"FAIL: {path.name} grants table-wide SELECT on "
                    f"public.dispensaries to {sorted(roles & PUBLIC_ROLES)}. "
                    f"This exposes every column including PII. Replace with "
                    f"a column-level grant against the allowlist."
                )

        # Capture the latest column-level GRANT to a public role.
        for m in GRANT_RE.finditer(sql):
            roles = parse_roles(m.group("roles"))
            if not (roles & PUBLIC_ROLES):
                continue
            cols = set(parse_columns(m.group("cols")))
            latest_grant_cols = cols
            latest_grant_file = path.name
            post_grant_revokes = set()
            log.append(
                f"GRANT in {path.name}: roles={sorted(roles & PUBLIC_ROLES)} "
                f"cols={sorted(cols)}"
            )

        # Capture column-level REVOKEs that land AFTER the latest grant.
        if latest_grant_cols is not None:
            for m in REVOKE_COLS_RE.finditer(sql):
                roles = parse_roles(m.group("roles"))
                if not (roles & PUBLIC_ROLES):
                    continue
                cols = set(parse_columns(m.group("cols")))
                post_grant_revokes |= cols
                log.append(
                    f"REVOKE in {path.name}: roles={sorted(roles & PUBLIC_ROLES)} "
                    f"cols={sorted(cols)}"
                )

    if latest_grant_cols is None:
        raise SystemExit(
            "FAIL: no column-level GRANT SELECT on public.dispensaries to "
            "anon/authenticated found in supabase/migrations/. The allowlist "
            "convention requires at least one such grant; without it the "
            "table is fully revoked from public roles."
        )

    effective = latest_grant_cols - post_grant_revokes
    log.append(
        f"Effective allowlist drawn from {latest_grant_file}: "
        f"{sorted(effective)}"
    )
    return effective, log


def load_canonical_allowlist(path: Path) -> set[str]:
    data = json.loads(path.read_text(encoding="utf-8"))
    cols = data.get("allowlist")
    if not isinstance(cols, list) or not cols:
        raise SystemExit(
            f"FAIL: {path} is missing a non-empty 'allowlist' array."
        )
    return {str(c).lower() for c in cols}


def main() -> int:
    if not MIGRATIONS_DIR.is_dir():
        raise SystemExit(f"FAIL: migrations dir not found at {MIGRATIONS_DIR}")
    if not ALLOWLIST_JSON.is_file():
        raise SystemExit(f"FAIL: allowlist JSON not found at {ALLOWLIST_JSON}")

    effective, log = find_effective_allowlist(MIGRATIONS_DIR)
    canonical = load_canonical_allowlist(ALLOWLIST_JSON)

    missing_from_grant = sorted(canonical - effective)
    extra_in_grant = sorted(effective - canonical)

    if not missing_from_grant and not extra_in_grant:
        print(
            f"OK: dispensaries PII allowlist matches "
            f"({len(canonical)} columns)."
        )
        return 0

    print("FAIL: dispensaries PII allowlist drift detected.\n")
    print("Migrations parse log:")
    for line in log:
        print(f"  - {line}")
    print()
    if extra_in_grant:
        print(
            "Columns granted to anon/authenticated in migrations but NOT in "
            f"scripts/dispensaries-pii-allowlist.json: {extra_in_grant}"
        )
        print(
            "  Action: confirm each new column is non-PII, then add it to "
            "the JSON allowlist. If it is PII, remove it from the GRANT "
            "block in a follow-up migration."
        )
    if missing_from_grant:
        print(
            "Columns in scripts/dispensaries-pii-allowlist.json but NOT "
            f"granted to anon/authenticated by any migration: "
            f"{missing_from_grant}"
        )
        print(
            "  Action: either add a follow-up GRANT SELECT migration for "
            "these columns, or remove them from the JSON allowlist."
        )
    return 1


if __name__ == "__main__":
    sys.exit(main())
