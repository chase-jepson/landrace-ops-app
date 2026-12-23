"""Tests for Procrastinate app registration (no live DB required)."""
from __future__ import annotations

import pytest

from api.services.queue import tasks  # noqa: F401  # register tasks (side-effect)
from api.services.queue.app import procrastinate_app


def test_run_comparison_task_is_registered():
    assert 'run_comparison' in procrastinate_app.tasks


def test_task_queue_is_comparisons():
    t = procrastinate_app.tasks['run_comparison']
    assert t.queue == 'comparisons'


def test_task_retry_strategy_present():
    t = procrastinate_app.tasks['run_comparison']
    # procrastinate 3.8.x normalizes `retry=<int>` into a RetryStrategy object
    # on the task; there is no top-level `.retry` int attribute. The presence
    # of a RetryStrategy (vs None) is the deterministic check.
    assert t.retry_strategy is not None


@pytest.mark.parametrize(
    'env,expected',
    [
        (None, True),
        ('true', True),
        ('TRUE', True),
        ('false', False),
        ('0', True),   # only 'false' disables
        ('', True),
    ],
)
def test_worker_enabled_env_parsing(env, expected, monkeypatch):
    from api import db as db_mod
    if env is None:
        monkeypatch.delenv('PROCRASTINATE_WORKER_ENABLED', raising=False)
    else:
        monkeypatch.setenv('PROCRASTINATE_WORKER_ENABLED', env)
    assert db_mod._worker_enabled() is expected
