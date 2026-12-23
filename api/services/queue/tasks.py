"""Procrastinate task registrations.

Tasks are registered by NAME here so that HTTP routes (Plan 32-07) can
``.defer_async`` the job without importing the implementation. The real
body lives in ``api.services.pipeline.executor.run_pipeline`` (Plan 32-10).

Path-choice note: Plan 32-04 shipped tasks under ``api.services.queue.``
Plan 32-10's interface block referenced ``api.services.procrastinate.tasks``
— a naming mismatch from plan-time research. We keep the tasks in
``queue/`` (matches 32-04, all tests, all routes, and the FastAPI lifespan
wiring) and extend the stub body here. No duplicate ``procrastinate/``
package is created.
"""
from __future__ import annotations

import logging
import os
import time as _time

from api.services.queue.app import procrastinate_app

log = logging.getLogger('phase32.queue')


@procrastinate_app.task(
    name='run_comparison', queue='comparisons', retry=2,
)
async def run_comparison(run_id: str) -> None:
    '''Top-level pipeline job — delegates to run_pipeline (Plan 32-10).

    Retry=2 gives us automatic recovery on transient asyncpg errors
    (Procrastinate's SKIP LOCKED prevents double-processing).
    '''
    log.info('run_comparison: starting run_id=%s', run_id)
    from api.db import get_pool
    from api.services.pipeline.executor import run_pipeline

    pool = get_pool()
    await run_pipeline(pool, run_id)
    log.info('run_comparison: completed run_id=%s', run_id)


async def warm_geojson_cache_inline() -> None:
    '''Inline implementation of the geojson warm task. Safe to call from a
    FastAPI BackgroundTask (no procrastinate dependency).

    The procrastinate-registered ``warm_geojson_cache`` task below is a
    thin wrapper around this so future queue-driven schedulers can reuse
    the same code path.
    '''
    log.info('warm_geojson_cache: starting')

    from api.db import get_pool
    from api.routers.dispensaries import (
        GEOJSON_R2_KEY,
        _build_geojson_payload,
        _geojson_cache,
        _geojson_cache_key,
    )

    pool = get_pool()
    raw, gzipped = await _build_geojson_payload(pool, [], [])
    _geojson_cache[_geojson_cache_key([], [])] = (_time.monotonic(), raw, gzipped)
    log.info(
        'warm_geojson_cache: in-process cache primed '
        '(raw=%d bytes, gzipped=%d bytes)',
        len(raw), len(gzipped),
    )

    if os.environ.get('GEOJSON_R2_ENABLED', '1') != '1':
        log.info('warm_geojson_cache: R2 upload disabled (GEOJSON_R2_ENABLED!=1)')
        return

    try:
        from api.services.r2 import client as r2_client

        await r2_client.put_object(
            key=GEOJSON_R2_KEY,
            body=gzipped,
            content_type='application/json',
            content_encoding='gzip',
        )
        log.info(
            'warm_geojson_cache: R2 upload succeeded key=%s bytes=%d',
            GEOJSON_R2_KEY, len(gzipped),
        )
    except Exception as exc:  # log + swallow — in-process cache still warm
        log.exception(
            'warm_geojson_cache: R2 upload failed key=%s err=%s',
            GEOJSON_R2_KEY, exc,
        )


@procrastinate_app.task(name='generate_report_pdf', queue='comparisons', retry=2)
async def generate_report_pdf(run_id: str) -> None:
    '''Eager PDF render for a paid run.

    Enqueued by the executor right after a paid run is marked completed
    so the Download Report button can resolve to a real <a download>
    instead of paying the 5-15s Playwright render on every click.
    Retries on transient Playwright / R2 failures (procrastinate's SKIP
    LOCKED prevents double-render).
    '''
    log.info('generate_report_pdf: starting run_id=%s', run_id)
    from api.db import get_pool
    from api.services.pdf.eager import render_and_persist_pdf

    pool = get_pool()
    await render_and_persist_pdf(pool, run_id)
    log.info('generate_report_pdf: completed run_id=%s', run_id)


@procrastinate_app.task(name='warm_geojson_cache', queue='maintenance', retry=1)
async def warm_geojson_cache() -> None:
    '''Phase 36 P5.4 (api/01 H-4): pre-build the unfiltered geojson into
    the process-local cache and upload to R2 so the first map hit (in any
    Railway worker, anywhere in the world) doesn't pay the full
    scan + json.dumps cost.

    Runs nightly via an external cron trigger that POSTs to
    /api/internal/warm-geojson with X-Internal-Secret. Procrastinate has
    no native scheduler — see docs/operations/cron-triggers.md.

    Phase 36 D5: also persists the gzipped payload to R2 under
    ``GEOJSON_R2_KEY`` so the endpoint can serve from durable storage
    across worker restarts. Gated on ``GEOJSON_R2_ENABLED`` (default 1).
    R2 upload failures are logged but do NOT fail the task — the
    in-process cache is still warm.

    This wrapper just delegates to ``warm_geojson_cache_inline`` so the
    same body can be invoked either via procrastinate (when a worker is
    present) or directly via a FastAPI BackgroundTask (today's path).
    '''
    await warm_geojson_cache_inline()
