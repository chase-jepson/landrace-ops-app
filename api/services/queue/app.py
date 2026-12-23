"""Procrastinate App singleton (D-16) — uses DIRECT Postgres URL (port 5432).

Pitfall 1 (RESEARCH.md): the pooled URL at port 6543 is PgBouncer in transaction
mode. Procrastinate relies on LISTEN/NOTIFY (long-held connections + stateful
notifications) which DO NOT survive transaction-mode pooling. Use the direct
host URL exclusively.

Deviation vs 32-04-PLAN (Rule 1 - Bug): procrastinate 3.8.1 re-exports
``PsycopgConnector`` at the top level; ``procrastinate.contrib.psycopg`` does
NOT exist in 3.8.x (the ``contrib`` submodule is empty). Imported from the
package root instead.
"""
from __future__ import annotations

import os

from procrastinate import App, PsycopgConnector

# Direct URL is REQUIRED (not the pooled 6543 URL — see Pitfall 1 above).
DIRECT_URL = os.environ.get('SUPABASE_DIRECT_URL', '')


# Procrastinate's PsycopgConnector requires a non-empty conninfo to construct.
# In dev/test environments where SUPABASE_DIRECT_URL is unset we still want the
# module to import (so unit tests that mock env / check task registration keep
# working); runtime code paths that actually talk to the DB (apply_schema,
# run_worker, defer_async) guard on DIRECT_URL explicitly.
_CONNINFO = DIRECT_URL or 'postgresql://unset@unset/unset'

procrastinate_app = App(
    connector=PsycopgConnector(conninfo=_CONNINFO),
)
