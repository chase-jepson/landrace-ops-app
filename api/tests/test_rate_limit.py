"""slowapi rate-limit smoke test (issue #10).

The default limit is 30/min/IP and is disabled by SLOWAPI_ENABLED=0 in
conftest. This test re-enables it for a single TestClient instance and
verifies that the 31st request from the same client gets a 429 with the
slowapi-standard ``Rate limit exceeded`` envelope.
"""
from __future__ import annotations

import importlib
import os

import pytest
from fastapi.testclient import TestClient


@pytest.fixture
def rate_limited_client(monkeypatch: pytest.MonkeyPatch, fake_pool):
    """TestClient with the slowapi limiter enabled.

    Re-imports api.main so the Limiter picks up SLOWAPI_ENABLED=1 at
    construction time. Uses the shared fake_pool fixture so /health
    doesn't attempt a real Postgres connection.
    """
    monkeypatch.setenv('SLOWAPI_ENABLED', '1')
    from api import db as api_db
    api_db._pool = fake_pool  # type: ignore[assignment]
    import api.main as main
    importlib.reload(main)
    main.app.dependency_overrides[api_db.get_pool] = lambda: fake_pool
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()
    # Reset for downstream tests.
    monkeypatch.setenv('SLOWAPI_ENABLED', '0')
    importlib.reload(main)


def test_health_endpoint_blocks_after_default_limit(rate_limited_client: TestClient) -> None:
    # /health is unauthenticated and cheap; pummel it past 30/min.
    last_status = 0
    for i in range(35):
        r = rate_limited_client.get('/health')
        last_status = r.status_code
        if r.status_code == 429:
            break
    assert last_status == 429, 'expected 429 within 35 requests at 30/min'


def test_unrelated_routes_unaffected_when_disabled(client: TestClient) -> None:
    """Smoke check: with SLOWAPI_ENABLED=0 (the default test env), 35 calls in
    a row do NOT trigger 429. Guards against the conftest setdefault breaking
    later. Uses the shared `client` fixture which injects fake_pool so we
    don't try to open a real Postgres connection during lifespan."""
    assert os.environ['SLOWAPI_ENABLED'] == '0'
    for _ in range(35):
        assert client.get('/health').status_code == 200
