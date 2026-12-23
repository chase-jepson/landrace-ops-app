"""Tests for GET /api/compare/runs/{run_id}/improvements/{i}/csv.

Covers both auth paths (PR 2.2):
  - Supabase session (current_user) — original behavior, RLS-scoped.
  - HMAC render token (?token=...) — bypasses ownership check so the
    agent-review bundle script can capture per-improvement CSVs across
    runs the e2e user does not own (#204, #222, #241, #253, #258,
    #260, #261).

The payment-required + run-not-complete + run-not-found gates apply
on both paths.
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone

import pytest

from api.services.pdf.render_token import mint_token
from api.tests.test_compare_routes._helpers import auth_headers, new_uuid


# Mint tokens with a deterministic secret so the API verify call lines up.
@pytest.fixture(autouse=True)
def _set_pdf_token_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv('PDF_RENDER_TOKEN_SECRET', 'test-secret-key-for-csv-pytest')


class _ScriptedConn:
    """Mirrors the helper used by test_report.py — keeps fixtures local
    to this module so we can stage rows independently per test."""

    def __init__(self) -> None:
        self.fetchrow_queue: list = []
        self.sql_log: list[tuple[str, tuple]] = []

    async def fetchrow(self, sql: str, *args) -> dict | None:
        self.sql_log.append((sql, args))
        if not self.fetchrow_queue:
            return None
        return self.fetchrow_queue.pop(0)

    async def fetchval(self, sql: str, *args):
        self.sql_log.append((sql, args))
        return 0

    async def execute(self, sql: str, *args) -> str:
        return 'OK'

    async def fetch(self, sql: str, *args):
        return []


def _use_scripted(db_pool, conn: _ScriptedConn) -> None:
    db_pool.conn = conn


def _paid_run_with_one_card(run_id: str) -> dict:
    """A completed paid run with one CSV-exportable improvement card.

    The card has dimension=metadata_completeness + size in its title, so
    gap_kind_for_card returns 'metadata_completeness:size'. The
    home_products list contains one product missing a size (affected)
    and one with a size (not affected) — the resulting CSV should
    contain exactly one row of data.
    """
    return {
        'id': run_id,
        'status': 'completed',
        'tier': 'paid',
        'rubric_version': 'stub:test',
        'full_report_json': json.dumps({
            'overall_score': 78.4,
            'improvements': [
                {
                    'id': 'tip_size',
                    'dimension': 'metadata_completeness',
                    'title': 'Backfill size on remaining SKUs',
                    'uplift': 3.4,
                },
            ],
            'home_products': [
                {
                    'id': 'sku-1',
                    'name': 'Blue Dream',
                    'brand': 'Acme',
                    'category': 'Flower',
                    'size': '',
                    'price_cents': 3500,
                    'thc_pct': 22.0,
                },
                {
                    'id': 'sku-2',
                    'name': 'OG Kush',
                    'brand': 'Acme',
                    'category': 'Flower',
                    'size': '3.5g',
                    'price_cents': 4000,
                    'thc_pct': 24.0,
                },
            ],
        }),
        'completed_at': datetime(2026, 4, 23, 12, 0, 0, tzinfo=timezone.utc),
        'created_at': datetime(2026, 4, 23, 11, 0, 0, tzinfo=timezone.utc),
        'home_dispensary_id': 'home-abc',
        'pdf_url': None,
        'home_name': 'Test Home Store',
        'home_city': 'Los Angeles',
        'home_state': 'CA',
    }


# ---------------------------------------------------------------------------
# Token-auth path (the new code path added by PR 2.2)
# ---------------------------------------------------------------------------


def test_csv_with_valid_token_returns_csv_no_session(client, db_pool):
    """Mint a valid token, call the endpoint with NO Authorization header,
    and assert 200 + correctly rendered CSV content."""
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_run_with_one_card(run_id)]
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 200, resp.text
    assert resp.headers['content-type'].startswith('text/csv')
    body = resp.text
    # Header row + one data row (only sku-1 is missing a size).
    lines = [ln for ln in body.splitlines() if ln.strip()]
    assert len(lines) == 2
    assert lines[0].startswith('product_id,name,brand,category,size,')
    assert 'sku-1' in lines[1]
    assert 'sku-2' not in body


def test_csv_with_invalid_token_returns_401(client, db_pool):
    """Garbage token signature should 401 BEFORE any DB read."""
    run_id = new_uuid()
    conn = _ScriptedConn()
    # Stage a row anyway — if the auth check is wrong we'd see a 200
    # leak instead of the 401 we're asserting.
    conn.fetchrow_queue = [_paid_run_with_one_card(run_id)]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token=not-a-real-token',
    )
    assert resp.status_code == 401
    detail = resp.json()['detail']
    assert detail['error'] == 'invalid_or_expired_token'
    assert detail['code'] == 'unauthorized'


def test_csv_with_token_for_wrong_run_returns_401(client, db_pool):
    """Token bound to run A must NOT validate when used against run B."""
    run_a = new_uuid()
    run_b = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_run_with_one_card(run_b)]
    _use_scripted(db_pool, conn)

    token_for_a = mint_token(run_a)
    resp = client.get(
        f'/api/compare/runs/{run_b}/improvements/0/csv?token={token_for_a}',
    )
    assert resp.status_code == 401


def test_csv_with_no_token_and_no_session_returns_401(client, db_pool):
    """No token AND no Authorization header should 401."""
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_run_with_one_card(run_id)]
    _use_scripted(db_pool, conn)

    resp = client.get(f'/api/compare/runs/{run_id}/improvements/0/csv')
    assert resp.status_code == 401
    detail = resp.json()['detail']
    assert detail['error'] == 'auth_required'


def test_csv_token_bypasses_user_ownership_check(client, db_pool):
    """A non-owner with a valid token can fetch the CSV.

    This is the core regression-prevention case for #204/#222/#241/#253/
    #258/#260/#261. Pre-fix, the agent-review bundle script's e2e-test
    user was not the run owner, so the user-auth'd endpoint 404'd. With
    the token branch in place, ownership is no longer required.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_run_with_one_card(run_id)]
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    # Token only — no Authorization header sent.
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 200, resp.text


def test_csv_free_tier_via_token_returns_200(client, db_pool):
    """Market Scan is free (2026-06-17): no payment gate. A free-tier run's
    improvement-card CSV exports the same as a paid run."""
    run_id = new_uuid()
    row = _paid_run_with_one_card(run_id)
    row['tier'] = 'free'
    conn = _ScriptedConn()
    conn.fetchrow_queue = [row]
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 200, resp.text


def test_csv_still_running_via_token_returns_409(client, db_pool):
    """Token bypasses ownership but NOT the run-status gate."""
    run_id = new_uuid()
    row = _paid_run_with_one_card(run_id)
    row['status'] = 'reading'
    conn = _ScriptedConn()
    conn.fetchrow_queue = [row]
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 409
    assert resp.json()['detail']['error'] == 'run_not_complete'


def test_csv_run_not_found_via_token_returns_404(client, db_pool):
    """Token verifies but the run row is missing — surface 404."""
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = []  # no row
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 404
    assert resp.json()['detail']['error'] == 'run_not_found'


# ---------------------------------------------------------------------------
# User-auth path (preserved behavior)
# ---------------------------------------------------------------------------


def test_csv_with_valid_session_still_works(client, db_pool):
    """Pre-fix path: signed-in run owner gets the CSV with no token."""
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_run_with_one_card(run_id)]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    assert 'sku-1' in resp.text


def test_csv_with_session_for_other_users_run_returns_404(client, db_pool):
    """Session-auth path must remain RLS-scoped: rows owned by a
    different user surface as 404 (not 403) per T-31-06.

    We simulate this by leaving fetchrow_queue empty — _load_run_row
    with a user_id will return None when the WHERE user_id = $2 clause
    matches nothing, which is exactly what cross-user RLS does.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = []
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv',
        headers=auth_headers(),
    )
    assert resp.status_code == 404


# ---------------------------------------------------------------------------
# Empty-CSV refusal (Issue #294)
# ---------------------------------------------------------------------------


def test_csv_returns_404_empty_csv_when_no_affected_rows(client, db_pool):
    """Issue #294: an action card with a CSV-exportable gap_kind but a
    home_products list where filter_affected matches zero rows used to
    hand operators an empty CSV. The endpoint now refuses; the FE can
    hide the Download button instead of breaking trust.

    Construct a run whose card promises a size-completeness CSV but
    where every product already has a size populated. filter_affected
    returns []; we expect a 404 with code 'empty_csv'.
    """
    run_id = new_uuid()
    row = _paid_run_with_one_card(run_id)
    # Overwrite home_products so every SKU has a size (no affected rows).
    payload = json.loads(row['full_report_json'])
    for p in payload['home_products']:
        p['size'] = '3.5g'
    row['full_report_json'] = json.dumps(payload)
    conn = _ScriptedConn()
    conn.fetchrow_queue = [row]
    _use_scripted(db_pool, conn)

    token = mint_token(run_id)
    resp = client.get(
        f'/api/compare/runs/{run_id}/improvements/0/csv?token={token}',
    )
    assert resp.status_code == 404, resp.text
    detail = resp.json()['detail']
    assert detail['error'] == 'csv_empty_for_card'
    assert detail['code'] == 'empty_csv'
    assert detail['gap_kind'] == 'metadata_completeness:size'
