"""Phase 36 D5 — internal cron endpoint tests."""
from __future__ import annotations

from unittest.mock import AsyncMock

import pytest


@pytest.fixture(autouse=True)
def _set_cron_secret(monkeypatch):
    monkeypatch.setenv('INTERNAL_CRON_SECRET', 'test-cron-secret')


def test_warm_geojson_rejects_missing_secret(client):
    r = client.post('/api/internal/warm-geojson')
    assert r.status_code == 401
    body = r.json()
    assert body['detail']['code'] == 'invalid_internal_secret'


def test_warm_geojson_rejects_wrong_secret(client):
    r = client.post(
        '/api/internal/warm-geojson',
        headers={'X-Internal-Secret': 'wrong'},
    )
    assert r.status_code == 401


def test_warm_geojson_fails_when_env_unset(client, monkeypatch):
    """Phase 35 fail-fast: missing env raises 500 (no fail-open default)."""
    monkeypatch.delenv('INTERNAL_CRON_SECRET', raising=False)
    r = client.post(
        '/api/internal/warm-geojson',
        headers={'X-Internal-Secret': 'anything'},
    )
    assert r.status_code == 500


def test_warm_geojson_runs_inline_with_valid_secret(client, monkeypatch):
    """Happy path: valid secret → schedule inline background task → 202."""
    fake_inline = AsyncMock(return_value=None)
    from api.services.queue import tasks as queue_tasks
    monkeypatch.setattr(queue_tasks, 'warm_geojson_cache_inline', fake_inline)

    r = client.post(
        '/api/internal/warm-geojson',
        headers={'X-Internal-Secret': 'test-cron-secret'},
    )
    assert r.status_code == 202, r.text
    body = r.json()
    assert body == {'accepted': True, 'mode': 'inline_background'}
    # FastAPI's TestClient runs background tasks synchronously after the
    # response is built, so by the time we get here the task has been
    # awaited exactly once.
    fake_inline.assert_awaited_once()
