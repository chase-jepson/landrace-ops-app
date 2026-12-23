"""REQ-API-07 — reference guides list + slug fetch.

The reference library is private, so these tests write a small invented one.

2026-04-29 security hardening: routes now require admin. Happy-path tests
use the ``admin_client`` fixture (overrides ``require_admin``); the auth
gate test uses the vanilla ``client`` to confirm anonymous calls 401.
"""
import re

import pytest

from api.routers import reference_guides


@pytest.fixture(autouse=True)
def example_library(tmp_path, monkeypatch):
    section = tmp_path / 'compliance-legal'
    section.mkdir()
    for slug in ('legality', 'one', 'two', 'three', 'four', 'five'):
        (section / f'{slug}.md').write_text(
            f'# Example {slug}\n\n' + 'Placeholder text for tests. ' * 5,
        )
    monkeypatch.setattr(reference_guides, '_REFS_DIR', tmp_path)
    reference_guides._load_catalog.cache_clear()
    yield
    reference_guides._load_catalog.cache_clear()


def test_list_returns_data_envelope(admin_client):
    c, _ = admin_client
    r = c.get('/api/reference-guides')
    assert r.status_code == 200, r.text
    body = r.json()
    assert 'data' in body
    assert len(body['data']) > 5
    # Each entry has slug/title at minimum
    for item in body['data']:
        assert 'slug' in item and 'title' in item
        assert re.match(r'^[a-z0-9-]+$', item['slug'])


def test_legality_slug_returns_markdown(admin_client):
    c, _ = admin_client
    r = c.get('/api/reference-guides/legality')
    assert r.status_code == 200, r.text
    body = r.json()
    assert body['slug'] == 'legality'
    assert body['title']
    assert isinstance(body['markdown'], str)
    assert len(body['markdown']) > 100


def test_invalid_slug_rejected(admin_client):
    c, _ = admin_client
    r = c.get('/api/reference-guides/..%2Fetc%2Fpasswd')
    # Either 400 (regex rejection) or 404 (file not found)
    assert r.status_code in (400, 404)


def test_nonexistent_slug_404(admin_client):
    c, _ = admin_client
    r = c.get('/api/reference-guides/definitely-not-a-real-guide-xyz')
    assert r.status_code == 404


def test_anonymous_caller_blocked(client):
    """No bearer → 401 from current_user."""
    r = client.get('/api/reference-guides')
    assert r.status_code == 401
    r2 = client.get('/api/reference-guides/legality')
    assert r2.status_code == 401
