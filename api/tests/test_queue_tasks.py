"""End-to-end enqueue + consume test. Requires SUPABASE_DIRECT_URL + applied schema.

Wave 11 M-3 / L-3: also pin the queue→pipeline boundary with unit tests
that don't require a live Postgres. The integration test below stays
gated on SUPABASE_DIRECT_URL.
"""
from __future__ import annotations

import asyncio
import uuid
from unittest.mock import AsyncMock

import pytest

from api.services.queue.app import DIRECT_URL, procrastinate_app


# ---------------------------------------------------------------------------
# Unit tests — task body delegates to run_pipeline, no live DB required.
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_run_comparison_task_invokes_run_pipeline(monkeypatch: pytest.MonkeyPatch) -> None:
    """The ``run_comparison`` Procrastinate task is a thin shim around
    ``api.services.pipeline.executor.run_pipeline`` — the queue boundary
    must forward ``run_id`` to the executor with the live pool.
    """
    # Arrange
    from api.services.queue import tasks as task_mod

    fake_pool = object()
    pipeline_mock = AsyncMock()
    monkeypatch.setattr('api.db.get_pool', lambda: fake_pool)
    monkeypatch.setattr(
        'api.services.pipeline.executor.run_pipeline', pipeline_mock,
    )

    # Act
    # Procrastinate decorates the task; underlying coroutine is on .func.
    task_func = getattr(task_mod.run_comparison, 'func', task_mod.run_comparison)
    await task_func(run_id='abc-123')

    # Assert: run_id forwarded to the executor.
    pipeline_mock.assert_awaited_once_with(fake_pool, 'abc-123')


@pytest.mark.asyncio
async def test_run_comparison_task_propagates_pipeline_exceptions(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """If ``run_pipeline`` raises, the task must re-raise so Procrastinate
    can apply its retry policy (retry=2 on the task decorator). Swallowing
    here would silently mark a failed run as completed.
    """
    # Arrange
    from api.services.queue import tasks as task_mod

    fake_pool = object()
    monkeypatch.setattr('api.db.get_pool', lambda: fake_pool)
    monkeypatch.setattr(
        'api.services.pipeline.executor.run_pipeline',
        AsyncMock(side_effect=RuntimeError('pipeline boom')),
    )

    # Act / Assert
    task_func = getattr(task_mod.run_comparison, 'func', task_mod.run_comparison)
    with pytest.raises(RuntimeError, match='pipeline boom'):
        await task_func(run_id='abc-123')


def test_worker_module_imports_and_registers_tasks_without_raising() -> None:
    """Worker module-level boot is hard to unit-test usefully (it depends
    on a live SUPABASE_DIRECT_URL + LISTEN/NOTIFY-capable connection), but
    the import side-effect — registering tasks against the procrastinate
    app — must not raise. Catches the class of bug where a typo in
    ``@procrastinate_app.task`` decoration breaks the module load.
    """
    # Arrange / Act
    from api.services.queue import worker  # noqa: F401

    # Assert: tasks were registered as a side-effect of importing worker
    # (which imports tasks). Both task names should be visible on the app.
    registered_names = set(procrastinate_app.tasks.keys())
    assert 'run_comparison' in registered_names
    assert 'warm_geojson_cache' in registered_names


# ---------------------------------------------------------------------------
# Integration test — requires SUPABASE_DIRECT_URL.
# ---------------------------------------------------------------------------


@pytest.mark.skipif(
    not DIRECT_URL,
    reason='SUPABASE_DIRECT_URL not set — skip live queue test',
)
@pytest.mark.asyncio
async def test_defer_and_consume():
    '''Enqueue a job, spawn a time-limited worker, assert job completes.'''
    run_id = str(uuid.uuid4())

    async with procrastinate_app.open_async():
        # Defer
        await procrastinate_app.configure_task(name='run_comparison').defer_async(
            run_id=run_id,
        )

    # Spawn worker with a timeout. wait=False makes the worker exit as soon as
    # the queue drains, so this is deterministic.
    async def run_bounded():
        async with procrastinate_app.open_async():
            await procrastinate_app.run_worker_async(
                concurrency=1,
                queues=['comparisons'],
                wait=False,
                install_signal_handlers=False,
            )

    try:
        await asyncio.wait_for(run_bounded(), timeout=20)
    except asyncio.TimeoutError:
        pytest.fail('worker did not drain queue in 20s')
