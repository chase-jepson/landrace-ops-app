"""Worker entrypoint — invoked as an asyncio task from FastAPI lifespan."""
from __future__ import annotations

import asyncio
import logging

from api.services.queue.app import DIRECT_URL, procrastinate_app

# Side-effect: register tasks
from api.services.queue import tasks  # noqa: F401

log = logging.getLogger('phase32.queue.worker')


async def apply_schema() -> None:
    '''Idempotent: create Procrastinate tables if missing.'''
    if not DIRECT_URL:
        raise RuntimeError(
            'SUPABASE_DIRECT_URL not set — cannot apply Procrastinate schema'
        )
    async with procrastinate_app.open_async():
        await procrastinate_app.schema_manager.apply_schema_async()


async def run_worker() -> None:
    '''Run the Procrastinate worker. Cancelled by lifespan on shutdown.'''
    if not DIRECT_URL:
        log.warning('SUPABASE_DIRECT_URL not set — worker not starting')
        return
    # Concurrency=1 per D-19: the PDF browser is memory-hungry on small
    # servers. Queue filter: only 'comparisons' so we can add unrelated
    # queues later without this worker picking them up.
    while True:
        try:
            async with procrastinate_app.open_async():
                await procrastinate_app.run_worker_async(
                    concurrency=1,
                    queues=['comparisons'],
                    # The web server handles Ctrl+C and SIGTERM, and then cancels this task.
                    install_signal_handlers=False,
                )
        except asyncio.CancelledError:
            raise
        except Exception as e:  # noqa: BLE001
            log.exception('worker crashed: %s — restarting in 10s', e)
            await asyncio.sleep(10)
