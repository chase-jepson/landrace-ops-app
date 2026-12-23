"""Internal-only endpoints triggered by external cron services.

Phase 36 D5 (P5.4 carry-over): Procrastinate has no native scheduler, so
an external scheduler calls these endpoints with a shared secret. See
docs/operations/cron-triggers.md.

Auth model
----------
Each request must carry header ``X-Internal-Secret`` whose value matches
the ``INTERNAL_CRON_SECRET`` env var. Per Phase 35 fail-fast policy the
endpoint refuses to start at all if the env var is unset — there is no
fail-open default. Mismatched/missing header returns 401.

Execution model
---------------
The work runs inline via FastAPI's ``BackgroundTasks`` (the cron service
doesn't need to wait on it; we ack immediately with 202). This avoids the
need for a procrastinate worker process for what is today a single
nightly task. If queue-driven scheduling lands later, the same
``warm_geojson_cache_inline`` body is wrapped by the procrastinate task
in ``api/services/queue/tasks.py``.

Endpoints
---------
* POST /api/internal/warm-geojson — runs ``warm_geojson_cache_inline``.

Cron schedule + URL templates live in ``docs/operations/cron-triggers.md``.
"""
from __future__ import annotations

import logging
import os

from fastapi import APIRouter, BackgroundTasks, Header, HTTPException, status
from fastapi.responses import JSONResponse

router = APIRouter()
log = logging.getLogger('phase36.internal')


def _required_secret() -> str:
    """Returns the configured cron secret, or raises if unset.

    Called per-request so that:
      1. Unit tests can monkeypatch ``INTERNAL_CRON_SECRET`` before
         hitting the endpoint without restarting the app.
      2. A misconfigured prod deploy fails loudly on the first cron hit
         instead of silently accepting unauthenticated requests.
    """
    secret = os.environ.get('INTERNAL_CRON_SECRET')
    if not secret:
        raise RuntimeError(
            'INTERNAL_CRON_SECRET is not set. The internal cron endpoints '
            'refuse to operate without a shared secret. Set the secret on '
            'Railway and in your cron host configuration.'
        )
    return secret


def _verify_secret(provided: str | None) -> None:
    try:
        expected = _required_secret()
    except RuntimeError as exc:
        log.error('internal cron endpoint misconfigured: %s', exc)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={
                'error': 'misconfigured',
                'code': 'internal_cron_secret_unset',
            },
        ) from exc
    if not provided or provided != expected:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={'error': 'unauthorized', 'code': 'invalid_internal_secret'},
        )


@router.post('/api/internal/warm-geojson', status_code=status.HTTP_202_ACCEPTED)
async def warm_geojson(
    background_tasks: BackgroundTasks,
    x_internal_secret: str | None = Header(default=None),
) -> JSONResponse:
    """Run the nightly geojson warm task in a background coroutine.

    Returns 202 immediately. The actual SQL + R2 upload happens after
    the response is sent (FastAPI's BackgroundTasks). Total work is
    ~1-2s for the unfiltered geojson build + gzip + R2 PUT.
    """
    _verify_secret(x_internal_secret)

    from api.services.queue.tasks import warm_geojson_cache_inline

    background_tasks.add_task(warm_geojson_cache_inline)

    log.info('warm_geojson cron accepted; running inline in background task')
    return JSONResponse(
        status_code=status.HTTP_202_ACCEPTED,
        content={'accepted': True, 'mode': 'inline_background'},
    )
