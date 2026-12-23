"""Admin audit-log writer.

The withAdminAudit middleware in web-next records POST/PATCH/DELETE on
/api/admin/*. This module adds a parallel writer for GET reads against
sensitive admin surfaces — CSV exports and the user 360 timeline — so
the admin_audit_log answers "what data did this user pull before their
admin access was revoked?".

Writes are best-effort: failures log and swallow rather than breaking
the underlying admin response. The audit row uses verb='GET' (added to
the CHECK constraint by 20260426181000_admin_audit_log_get_verb.sql).
"""
from __future__ import annotations

import json
import logging

import asyncpg


log = logging.getLogger('phase35.admin_audit')


async def record_admin_get(
    pool: asyncpg.Pool,
    *,
    actor_user_id: str,
    route: str,
    target_id: str | None = None,
    request_body: dict | None = None,
    response_status: int = 200,
    duration_ms: int = 0,
) -> None:
    """Write one GET row to admin_audit_log. Best-effort; never raises.

    `target_id` should be the resource identifier the GET reveals (e.g.
    a user_id for /admin/users/{id}/timeline, a resource name for export).
    `request_body` is reserved for future query-param capture; today it
    encodes the date range filters when relevant.
    """
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                '''
                INSERT INTO public.admin_audit_log (
                    actor_user_id, route, verb, request_body, target_id,
                    response_status, duration_ms
                )
                VALUES ($1::uuid, $2, 'GET', $3::jsonb, $4, $5, $6)
                ''',
                actor_user_id,
                route,
                json.dumps(request_body or {}),
                target_id,
                response_status,
                duration_ms,
            )
    except Exception as exc:  # noqa: BLE001
        # Audit-write failure on a sensitive admin GET is the kind of event
        # an oncall actually wants to see — bump to ERROR so it surfaces in
        # Railway's default log filter (silent-failure M-2). Still
        # swallowed so the underlying admin response succeeds.
        log.error(
            'admin_audit_get_failed actor=%s route=%s target=%s err=%s',
            actor_user_id, route, target_id, exc,
        )
