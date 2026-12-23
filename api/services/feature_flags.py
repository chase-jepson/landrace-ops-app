"""Feature flag reader for FastAPI.

Reads `public.feature_flags.value` (jsonb) by key. Cached for FLAG_TTL_SECONDS
to avoid hammering the DB on hot paths (e.g. POST /api/compare/runs).

The cache TTL matches the Next.js middleware FlagCache (60s) so the
admin's "flip flag" experience is consistent across surfaces. Realtime
push (publication added in 20260424011000) could replace polling later;
60-second staleness is acceptable for kill-switches because the admin UI
calls revalidatePath(s) and any in-flight request that started before
the flip is allowed to finish.

Default: missing key resolves to False (fail-closed). Callers decide
what failed-closed means at the call site (e.g. allow signups, allow
paid runs) — pass `default_when_on` so the boolean can be inverted at
the call site without losing readability.
"""
from __future__ import annotations

import json
import logging
import time

import asyncpg

logger = logging.getLogger(__name__)

_FLAG_TTL_SECONDS = 60.0
_cache: dict[str, tuple[bool, float]] = {}


async def is_feature_enabled(pool: asyncpg.Pool, key: str) -> bool:
    """Return True iff feature_flags[key].value === true.

    asyncpg returns jsonb as a Python str when no codec is registered; the
    api.db pool does not register one, so we json.loads() defensively.
    """
    now = time.monotonic()
    cached = _cache.get(key)
    if cached and cached[1] > now:
        return cached[0]
    async with pool.acquire() as conn:
        raw = await conn.fetchval(
            'SELECT value FROM public.feature_flags WHERE key = $1',
            key,
        )
    if isinstance(raw, str):
        try:
            value = json.loads(raw)
        except (TypeError, ValueError) as exc:
            # ECC silent-failure L-2: an operator typo in feature_flags.value
            # (e.g. "tru" instead of "true") would silently fall through to
            # `value=None` and resolve to False (fail-closed). Log so the
            # garbage write is visible.
            logger.warning(
                'feature_flag_value_invalid flag=%s value=%r err=%s',
                key, raw[:80], str(exc)[:120],
            )
            value = None
    else:
        value = raw
    enabled = value is True
    _cache[key] = (enabled, now + _FLAG_TTL_SECONDS)
    return enabled


def _reset_cache_for_test() -> None:
    """Clear the in-process flag cache. Test-only helper."""
    _cache.clear()
