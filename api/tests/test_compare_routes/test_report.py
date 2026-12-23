"""Tests for GET /api/compare/runs/{run_id}/report.

Covers the status gates (Market Scan is free as of 2026-06-17, so there is no
tier gate):
  - completed + paid → 200 + full ReportPayload.
  - completed + free → 200 + full ReportPayload (no payment gate).
  - reading/scoring → 409 (run_not_complete).
  - not-found / other-user → 404.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

from api.tests.test_compare_routes._helpers import auth_headers, new_uuid


class _ScriptedConn:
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


def _use_scripted(db_pool, conn):
    db_pool.conn = conn


def _paid_report_row(run_id: str) -> dict:
    return {
        'id': run_id,
        'status': 'completed',
        'tier': 'paid',
        'rubric_version': 'stub:test',
        'full_report_json': json.dumps({
            'overall_score': 78.4,
            'dimensions': [
                {'dimension': 'metadata_completeness', 'score': 80.0,
                 'weight': 0.12, 'evidence': {}},
                {'dimension': 'content_quality', 'score': 75.0,
                 'weight': 0.15, 'evidence': {}},
            ],
            'leaderboard': [{'dispensary_id': 'x', 'rank': 1, 'score': 90}],
            'improvement_cards': [{'id': 'tip_1', 'uplift': 3.4}],
        }),
        'completed_at': datetime(2026, 4, 23, 12, 0, 0, tzinfo=timezone.utc),
        'created_at': datetime(2026, 4, 23, 11, 0, 0, tzinfo=timezone.utc),
        'home_dispensary_id': 'home-abc',
        'home_name': 'Test Home Store',
        'home_city': 'Los Angeles',
        'home_state': 'CA',
    }


def test_report_paid_completed_returns_full_payload(client, db_pool):
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_paid_report_row(run_id)]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['overall_score'] == 78.4
    assert body['rubric_version'] == 'stub:test'
    assert len(body['dimensions']) == 2
    assert body['dimensions'][0]['dimension'] == 'metadata_completeness'
    assert len(body['leaderboard']) == 1
    assert len(body['improvements']) == 1
    assert body['completed_at'].startswith('2026-04-23')
    assert body['home_store']['name'] == 'Test Home Store'
    assert body['run_status'] == 'completed'
    assert body['tier'] == 'paid'


def test_report_free_tier_returns_full_payload(client, db_pool):
    """Market Scan is free (2026-06-17): a tier='free' run serves its full
    stored report, identical to a paid run. No 402 gate."""
    run_id = new_uuid()
    row = _paid_report_row(run_id)
    row['tier'] = 'free'
    conn = _ScriptedConn()
    conn.fetchrow_queue = [row]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['overall_score'] == 78.4
    assert len(body['dimensions']) == 2
    assert len(body['leaderboard']) == 1
    assert len(body['improvements']) == 1
    assert body['tier'] == 'free'


def test_report_still_running_returns_409(client, db_pool):
    run_id = new_uuid()
    row = _paid_report_row(run_id)
    row['status'] = 'reading'
    conn = _ScriptedConn()
    conn.fetchrow_queue = [row]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 409
    detail = resp.json()['detail']
    assert detail['error'] == 'run_not_complete'
    assert detail['code'] == 'still_running'


def test_report_not_found_returns_404(client, db_pool):
    conn = _ScriptedConn()
    conn.fetchrow_queue = []  # no match
    _use_scripted(db_pool, conn)
    resp = client.get(
        f'/api/compare/runs/{new_uuid()}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 404
    assert resp.json()['detail']['error'] == 'run_not_found'


def test_report_requires_auth(client):
    resp = client.get(f'/api/compare/runs/{new_uuid()}/report')
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# PR 3.5 (closes #211): cohort_median + rank computed from leaderboard
# ---------------------------------------------------------------------------

def _row_with_leaderboard(run_id: str, scores: list[float]) -> dict:
    """Build a paid completed row whose leaderboard carries the given
    per-competitor overall_scores. Home overall is 70 unless overridden in
    the test by patching the parsed dict.
    """
    leaderboard = [
        {'dispensary_id': f'c{i}', 'overall_score': float(s)}
        for i, s in enumerate(scores)
    ]
    return {
        'id': run_id,
        'status': 'completed',
        'tier': 'paid',
        'rubric_version': 'stub:test',
        'full_report_json': json.dumps({
            'overall_score': 70.0,
            'dimensions': [],
            'leaderboard': leaderboard,
            'improvement_cards': [],
        }),
        'completed_at': datetime(2026, 4, 23, 12, 0, 0, tzinfo=timezone.utc),
        'created_at': datetime(2026, 4, 23, 11, 0, 0, tzinfo=timezone.utc),
        'home_dispensary_id': 'home-abc',
        'home_name': 'Test Home Store',
        'home_city': 'LA',
        'home_state': 'CA',
    }


def test_cohort_median_even_length_list_averages_middle_two(client, db_pool):
    """Regression for #211. With 10 competitor scores, the proper median
    is the average of the 5th and 6th values, not the 6th. Sorted scores
    [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] -> median = (50 + 60) / 2 = 55.
    The old `sorted[len // 2]` returned 60.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    scores = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]
    conn.fetchrow_queue = [_row_with_leaderboard(run_id, scores)]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['cohort_median'] == 55.0


def test_cohort_median_odd_length_list_returns_middle_value(client, db_pool):
    """Odd-length lists: median is the single middle value. Sorted
    [10, 20, 30, 40, 50] -> median = 30.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_row_with_leaderboard(run_id, [10, 20, 30, 40, 50])]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()['cohort_median'] == 30.0


def test_cohort_median_empty_leaderboard_falls_back_to_zero(client, db_pool):
    """No competitor scores -> rank=1, cohort_median=0.0. Matches the
    legacy fallback so older runs without per-competitor scores keep
    rendering without throwing.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    conn.fetchrow_queue = [_row_with_leaderboard(run_id, [])]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['cohort_median'] == 0.0
    assert body['rank'] == 1


def test_rank_counts_competitors_above_home_score(client, db_pool):
    """Rank = 1 + (# competitors with overall_score > home_overall). Home
    is 70; 4 competitors score above (80, 85, 90, 100), so rank = 5.
    """
    run_id = new_uuid()
    conn = _ScriptedConn()
    # Home overall in the fixture above is 70. 4 above, 5 below.
    conn.fetchrow_queue = [_row_with_leaderboard(
        run_id, [50, 55, 60, 65, 68, 80, 85, 90, 100],
    )]
    _use_scripted(db_pool, conn)

    resp = client.get(
        f'/api/compare/runs/{run_id}/report',
        headers=auth_headers(),
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body['rank'] == 5
