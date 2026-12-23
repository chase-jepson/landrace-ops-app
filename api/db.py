"""asyncpg pool lifecycle + Phase 32 queue worker boot (RESEARCH Pattern 2 + Pitfalls 1 & 2).

Pitfall 1: Supabase runs PgBouncer in transaction mode on port 6543. Driver
            prepared-statement caching breaks under it — MUST set
            ``statement_cache_size=0``.
Pitfall 2: Single Railway instance + Supabase's ~15 back-end slots means
            ``max_size`` has to stay tight. 10 is the paved road.
Phase 32:  Lifespan also boots the Procrastinate worker (D-16, D-19) as a
            background task when PROCRASTINATE_WORKER_ENABLED is truthy.
"""
from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

import asyncpg
from fastapi import FastAPI

DATABASE_URL = os.environ.get('SUPABASE_POOLER_URL', '')

_pool: asyncpg.Pool | None = None

_log = logging.getLogger('api.db')


def _is_prod() -> bool:
    """Mirror api.main._IS_PROD without creating an import cycle."""
    return (
        os.environ.get('RAILWAY_ENVIRONMENT', '').lower() == 'production'
        or os.environ.get('ENV', '').lower() == 'production'
    )


def _assert_security_env() -> None:
    """fail-fast in prod when security env vars
    that gate the F-12 IP cap are missing.

    `IP_HASH_PEPPER` is the only knob that turns the IP cap from no-op to
    enforced. A typo'd / unrotated secret silently disables the cap; we'd
    rather refuse to start than serve traffic with a defense missing.

    In non-prod we just log once at INFO so dev workflows aren't blocked.
    """
    if not os.environ.get('IP_HASH_PEPPER'):
        if _is_prod():
            raise RuntimeError(
                'IP_HASH_PEPPER unset in production — F-12 free-tier IP cap '
                'silently no-ops without it. Set the env var or remove this '
                'guard before starting.'
            )
        _log.info(
            'IP_HASH_PEPPER unset (non-prod) — F-12 IP cap disabled for this run',
        )

    # Proxies add to these headers, so the caller writes the first part.
    if os.environ.get('TRUSTED_IP_HEADER', '').strip().lower() in ('x-forwarded-for', 'forwarded'):
        raise RuntimeError(
            'TRUSTED_IP_HEADER must name a header that your proxy sets itself, '
            'such as cf-connecting-ip. For X-Forwarded-For, set '
            'FORWARDED_ALLOW_IPS instead.'
        )

    # Phase 36: Authorize.net credentials are warned-on at boot but not
    # required to start. The whole point of the payments_enabled feature
    # flag is to ship Phase 36 BEFORE merchant-account underwriting
    # completes. If creds are missing, paid flows raise at request time
    # via api.services.payments.factory.get_processor(); free flows are
    # unaffected.
    anet_keys = ('ANET_API_LOGIN_ID', 'ANET_TRANSACTION_KEY', 'ANET_SIGNATURE_KEY')
    anet_missing = [k for k in anet_keys if not os.environ.get(k)]
    if anet_missing:
        _log.warning(
            'authorize_net creds unset: %s — paid flows will 503 at request '
            'time. Set these in Railway before flipping payments_enabled=true.',
            ', '.join(anet_missing),
        )


async def init_pool() -> asyncpg.Pool:
    """Create and install the process-wide asyncpg pool."""
    global _pool
    if _pool is not None:
        return _pool
    _pool = await asyncpg.create_pool(
        DATABASE_URL,
        min_size=2,
        max_size=10,
        statement_cache_size=0,  # Pitfall 1 — PgBouncer transaction mode
        max_inactive_connection_lifetime=60.0,
        # Issue #38: cap any single query at 60s. Without this, a wedged
        # or slow analytical query can hold a pool
        # slot indefinitely; under max_size=10 that's one bad request
        # away from a full pool stall. Most legitimate queries finish in
        # under 5s; the 60s ceiling is well above the slowest known path
        # (compare.py's nearest-cohort lookup, ~30s on dev).
        command_timeout=60.0,
    )
    return _pool


async def close_pool() -> None:
    global _pool
    if _pool is not None:
        await _pool.close()
        _pool = None


def _worker_enabled() -> bool:
    """Return True unless PROCRASTINATE_WORKER_ENABLED is explicitly 'false'.

    Empty string / unset / any other value (including '0') is treated as
    'enabled' — only the exact string ``'false'`` (case-insensitive) disables
    the worker. This matches the plan's spec so web-only dynos can opt out
    with ``PROCRASTINATE_WORKER_ENABLED=false``.
    """
    return os.environ.get('PROCRASTINATE_WORKER_ENABLED', 'true').lower() != 'false'


@asynccontextmanager
async def lifespan(app: FastAPI):
    _assert_security_env()
    await init_pool()
    queue_task: asyncio.Task | None = None
    if _worker_enabled():
        # Import lazily so the API can boot even if procrastinate isn't
        # installed in the dev environment, and so module-import-time errors
        # surface at startup (where they're logged) rather than at definition.
        from api.services.queue.worker import run_worker
        queue_task = asyncio.create_task(run_worker(), name='phase32-queue-worker')
    try:
        yield
    finally:
        if queue_task is not None:
            queue_task.cancel()
            try:
                await queue_task
            except asyncio.CancelledError:
                pass
        await close_pool()


def get_pool() -> asyncpg.Pool:
    """FastAPI dependency — returns the live pool, asserts it's initialized."""
    assert _pool is not None, 'asyncpg pool not initialized; did lifespan run?'
    return _pool
