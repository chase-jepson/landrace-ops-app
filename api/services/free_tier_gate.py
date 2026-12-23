"""Free-tier entry gate for POST /api/compare/runs.

Three checks run in cost order:

  1. Email syntax + MX (DNS, in a thread so that it does not block)
  2. 30-day re-entry per (email, home store)
  3. Daily cap per IP hash. It needs IP_HASH_PEPPER, which production requires.

A bad email maps to 400. A tripped 30-day or IP check maps to 429.

Error envelope follows Phase 28 D-26:
  {'detail': {'error': {'code': <snake_case>, 'message': <human>}}}
"""
from __future__ import annotations

import asyncio
import hashlib
import os
from typing import Any

from fastapi import HTTPException, status

from api.services.email_validation import validate_email_with_mx


# per-day cap on free-tier creates per ip_hash. 5 is loose
# enough to cover shared-NAT households (a couple of operators on the
# same residential IP testing the funnel) but tight enough to make
# email-churn abuse costly.
_MAX_FREE_RUNS_PER_IP_PER_DAY = 5


def _hash_ip(remote_ip: str | None) -> str | None:
    """sha256(ip + pepper) hex string. Returns None when ip or pepper missing.

    The pepper (env var IP_HASH_PEPPER) defends against IPv4 brute-force
    rainbow-table attacks. When unset, ip_hash is None and the IP cap
    is off. Production refuses to start without it.
    """
    if not remote_ip:
        return None
    pepper = os.environ.get('IP_HASH_PEPPER')
    if not pepper:
        return None
    return hashlib.sha256((remote_ip + pepper).encode('utf-8')).hexdigest()


class FreeTierError(RuntimeError):
    """Internal error when the gate cannot complete (e.g., DB down).

    Currently unused — the gate converts known failure modes into HTTPException
    directly. Reserved for future non-HTTP failure paths (background job wiring).
    """


async def can_run_free_teaser(
    conn: Any, email: str, home_dispensary_id: str,
) -> bool:
    """Return True when no free_tier_attempts row exists for (email, home) in last 30d."""
    row = await conn.fetchrow(
        """
        SELECT 1 FROM free_tier_attempts
        WHERE email_lower = LOWER($1)
          AND home_dispensary_id = $2
          AND created_at > now() - interval '30 days'
        LIMIT 1
        """,
        email,
        home_dispensary_id,
    )
    return row is None


async def ip_attempt_count_today(conn: Any, ip_hash: str) -> int:
    """count today's free-tier attempts for one ip_hash."""
    row = await conn.fetchval(
        """
        SELECT count(*)::int FROM free_tier_attempts
        WHERE ip_hash = $1
          AND created_at_day = (now() AT TIME ZONE 'UTC')::date
        """,
        ip_hash,
    )
    return int(row or 0)


async def record_free_tier_attempt(
    conn: Any,
    email: str,
    home_dispensary_id: str,
    run_id: str | None = None,
    ip_hash: str | None = None,
) -> None:
    """Idempotent insert — ON CONFLICT DO NOTHING keyed on (email, home, day).

    `run_id` is optional because we write the attempt AFTER a successful
    comparison_runs INSERT; if that INSERT fails, no attempt row is written
    (no orphan), and retries stay within the per-day conflict window.

    `ip_hash` is optional (Phase 35 F-12); when set, lets the per-day IP
    cap track the attempt.
    """
    await conn.execute(
        """
        INSERT INTO free_tier_attempts (email_lower, home_dispensary_id, run_id, ip_hash)
        VALUES (LOWER($1), $2, $3, $4)
        ON CONFLICT (email_lower, home_dispensary_id, created_at_day) DO NOTHING
        """,
        email,
        home_dispensary_id,
        run_id,
        ip_hash,
    )


async def enforce_free_tier_entry(
    conn: Any,
    email: str,
    home_dispensary_id: str,
    remote_ip: str | None,
) -> tuple[str, str | None]:
    """Run the checks. Returns (normalized email, ip_hash) on
    success; raises HTTPException otherwise.

    Order:
      1. Email syntactic + MX (runs in thread to not block event loop)
      2. 30-day per-(email, home) gate (DB-backed)
      3. Per-day IP-hash attempt cap (DB-backed; F-12)
    """
    mx_ok, mx_result = await asyncio.to_thread(validate_email_with_mx, email)
    if not mx_ok:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={'error': {'code': 'email_invalid', 'message': mx_result}},
        )
    normalized_email = mx_result

    if not await can_run_free_teaser(conn, normalized_email, home_dispensary_id):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail={
                'error': {
                    'code': 'free_tier_exhausted',
                    'message': 'One free teaser per email per 30 days per home store.',
                },
            },
        )

    # IP-hash daily cap. Bypassed when no pepper or no IP.
    ip_hash = _hash_ip(remote_ip)
    if ip_hash is not None:
        attempts_today = await ip_attempt_count_today(conn, ip_hash)
        if attempts_today >= _MAX_FREE_RUNS_PER_IP_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    'error': {
                        'code': 'free_tier_ip_cap',
                        'message': 'Too many free runs from this network today. Try again tomorrow.',
                    },
                },
            )

    return normalized_email, ip_hash
