"""Tests for api.services.email.send — public send_* functions.

Behaviours:

  1. ``send_run_completed`` loads the run row (email + report context) and
     calls ResendClient.send with the right subject + recipient.
  2. On success, the function UPDATEs ``comparison_runs.emails_sent`` with
     a jsonb payload keyed by the send kind.
  3. If ResendClient.send raises EmailSendError, the function logs and
     returns None — it does NOT raise, and does NOT run the emails_sent
     UPDATE (email is not a transactional blocker).
  4. ``send_run_completed`` embeds ``{PUBLIC_BASE_URL}/market-scan/report/{id}``
     as the report URL.

Phase 3.7 review (H-1, H-3, M-4) removed the dead ``send_paid_run_queued``
and ``send_run_refunded`` functions; their tests were dropped with them.

All tests use the ``fake_pool`` fixture (conftest.py) and patch
``api.services.email.send.ResendClient`` so no httpx — let alone Resend
— ever touches the wire.
"""
from __future__ import annotations

import json
from unittest.mock import AsyncMock, MagicMock

from api.services.email.resend_client import EmailSendError
from api.services.email.send import send_run_completed


def _patch_resend(mocker, *, send_return: str = 'e_mid', send_exc: Exception | None = None):
    """Patch api.services.email.send.ResendClient with an async-context mock.

    Returns (client_cls_mock, client_instance) so tests can assert on
    ``client.send`` call args.
    """
    client_instance = MagicMock()
    if send_exc is not None:
        client_instance.send = AsyncMock(side_effect=send_exc)
    else:
        client_instance.send = AsyncMock(return_value=send_return)

    async_ctx = MagicMock()
    async_ctx.__aenter__ = AsyncMock(return_value=client_instance)
    async_ctx.__aexit__ = AsyncMock(return_value=None)

    cls_mock = MagicMock(return_value=async_ctx)
    mocker.patch('api.services.email.send.ResendClient', cls_mock)
    return cls_mock, client_instance


# 32-uat: _load_run_context derives email/overall_score/top_competitor from
# the real schema (auth.users join, teaser_score, full_report_json). Tests
# below supply a row with those fields so the fake_pool matches the new
# SELECT shape.
def _row(**overrides):
    base = {
        'id': 'run-1',
        'user_id': 'u1',
        'email': 'op@example.com',
        'home_store_name': 'Example Store',
        'teaser_score': 70.4,
        'full_report_json': json.dumps({
            'teaser': {'top_3_competitor_names': ['Foo Dispensary', 'Bar', 'Baz']}
        }),
        # PR 5.1 (#153): _load_run_context now reads emails_sent for the
        # idempotency guard. Default null so existing tests behave as
        # before; tests that need an "already sent" row override this.
        'emails_sent': None,
    }
    base.update(overrides)
    return base


async def test_send_run_completed_loads_row_and_calls_resend(mocker, fake_pool):
    fake_pool.conn.fetch_rows = [_row()]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    assert client.send.await_count == 1
    call = client.send.await_args
    assert call.kwargs['to'] == ['op@example.com']
    assert 'ready' in call.kwargs['subject'].lower()


async def test_send_logs_emails_sent_on_success(mocker, fake_pool):
    fake_pool.conn.fetch_rows = [_row()]
    _patch_resend(mocker, send_return='e_msg_123')

    await send_run_completed(fake_pool, 'run-1')

    # Find the UPDATE in the recorded SQL log.
    updates = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'emails_sent' in sql
    ]
    assert len(updates) == 1, f'expected 1 emails_sent UPDATE, saw {len(updates)}'
    sql, args = updates[0]
    # jsonb concat is the pattern mandated by the plan + 32-01 schema.
    assert "coalesce(emails_sent, '{}'::jsonb) ||" in sql
    payload = json.loads(args[0])
    assert 'run_completed' in payload
    assert payload['run_completed']['message_id'] == 'e_msg_123'
    assert 'ts' in payload['run_completed']


async def test_send_handles_list_shaped_emails_sent_not_yet_sent(mocker, fake_pool):
    """Issue #352: the run-create flow seeds emails_sent as a LIST
    ([{kind: 'created', ...}]), but the idempotency guard called .get() on it
    as if it were a dict, crashing every real run's completion email with
    'list object has no attribute get'. A list that does NOT contain a
    run_completed entry must still send (and not crash)."""
    fake_pool.conn.fetch_rows = [_row(
        emails_sent=json.dumps([{'kind': 'created', 'email': 'op@example.com'}]),
    )]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    assert client.send.await_count == 1, 'list-shaped emails_sent must not block a first send'


async def test_send_skips_when_list_already_has_run_completed(mocker, fake_pool):
    """Issue #352: when the list-shaped emails_sent already records a
    run_completed send, the idempotency guard must skip the resend."""
    fake_pool.conn.fetch_rows = [_row(
        emails_sent=json.dumps([
            {'kind': 'created', 'email': 'op@example.com'},
            {'kind': 'run_completed', 'message_id': 'prev-123'},
        ]),
    )]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    assert client.send.await_count == 0, 'must not resend when run_completed already in list'


async def test_send_skips_when_list_has_dict_shaped_run_completed_marker(mocker, fake_pool):
    """Issue #352: _send_and_log appends a dict-shaped marker
    ({run_completed: {...}}) via jsonb `||`; on a list-seeded row that lands
    as a list element rather than a key. The idempotency guard must still
    recognize it so a re-run does not double-send."""
    fake_pool.conn.fetch_rows = [_row(
        emails_sent=json.dumps([
            {'kind': 'created', 'email': 'op@example.com'},
            {'run_completed': {'ts': '2026-06-16T00:00:00+00:00', 'message_id': 'm1'}},
        ]),
    )]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    assert client.send.await_count == 0


async def test_send_skips_when_dict_already_has_run_completed(mocker, fake_pool):
    """Regression guard: the original dict shape ({run_completed: {...}})
    idempotency must still work after the list-tolerance fix."""
    fake_pool.conn.fetch_rows = [_row(
        emails_sent=json.dumps({'run_completed': {'message_id': 'prev-456'}}),
    )]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    assert client.send.await_count == 0


async def test_send_swallows_email_send_error(mocker, fake_pool):
    fake_pool.conn.fetch_rows = [_row()]
    _patch_resend(mocker, send_exc=EmailSendError('invalid_from'))

    # Must NOT raise — email is nice-to-have, never transactional.
    result = await send_run_completed(fake_pool, 'run-1')
    assert result is None

    # No UPDATE on emails_sent when the send failed — audit log reflects
    # reality, not attempt.
    updates = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'emails_sent' in sql
    ]
    assert updates == []


# ---------------------------------------------------------------------------
# PR 5.2 / #154 — alert_conditions_state observability for failed sends.
# ---------------------------------------------------------------------------


async def test_send_failure_bumps_email_send_failed_alert(mocker, fake_pool):
    """When ResendClient.send raises EmailSendError, the alert state row
    for ``email_send_failed`` flips to firing with run_id + kind in the
    payload — without this, RESEND_API_KEY outages stay invisible until
    a user complains."""
    fake_pool.conn.fetch_rows = [_row(id='run-failed')]
    _patch_resend(mocker, send_exc=EmailSendError('invalid_from'))

    await send_run_completed(fake_pool, 'run-failed')

    bumps = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'alert_conditions_state' in sql
        and 'currently_firing = TRUE' in sql
        and "condition_key = 'email_send_failed'" in sql
    ]
    assert len(bumps) == 1, f'expected 1 alert bump, saw {len(bumps)}'
    _sql, args = bumps[0]
    payload = json.loads(args[0])
    assert payload['run_id'] == 'run-failed'
    assert payload['kind'] == 'run_completed'
    assert 'invalid_from' in payload['err']


async def test_send_failure_alert_bump_swallows_db_error(mocker, fake_pool):
    """If the alert UPDATE itself blows up (dead table, RLS, whatever),
    the failure path must still return cleanly. A broken alerts table
    must never re-raise into the executor."""
    fake_pool.conn.fetch_rows = [_row()]
    _patch_resend(mocker, send_exc=EmailSendError('invalid_from'))

    bump = mocker.patch(
        'api.services.email.send._bump_alert_email_send_failed',
        side_effect=RuntimeError('alerts table missing'),
    )

    # Must NOT raise.
    result = await send_run_completed(fake_pool, 'run-1')
    assert result is None
    assert bump.await_count == 1


async def test_send_success_resets_email_send_failed_alert(mocker, fake_pool):
    """A healthy send auto-clears the alert so the dashboard doesn't stay
    red forever — it only stays firing until the next successful delivery."""
    fake_pool.conn.fetch_rows = [_row()]
    _patch_resend(mocker, send_return='e_msg_ok')

    await send_run_completed(fake_pool, 'run-1')

    resets = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'alert_conditions_state' in sql
        and 'currently_firing = FALSE' in sql
        and "condition_key = 'email_send_failed'" in sql
    ]
    assert len(resets) == 1, f'expected 1 alert reset, saw {len(resets)}'


async def test_send_run_completed_embeds_report_url(mocker, fake_pool, monkeypatch):
    # Lock PUBLIC_BASE_URL for deterministic assertion.
    monkeypatch.setattr(
        'api.services.email.send.PUBLIC_BASE_URL',
        'https://landraceops.com',
    )
    fake_pool.conn.fetch_rows = [_row(id='run-77')]
    _cls, client = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-77')

    call = client.send.await_args
    # 32-uat: canonical report path is /market-scan/report/{id} per Phase 29
    # route lock; the stale /compare/runs/ path from the plan was renamed.
    assert 'https://landraceops.com/market-scan/report/run-77' in call.kwargs['html']
    assert 'https://landraceops.com/market-scan/report/run-77' in call.kwargs['text']


async def test_send_handles_missing_run_row_without_raising(mocker, fake_pool):
    # fetch_rows empty → fetchrow returns None → function logs + returns.
    fake_pool.conn.fetch_rows = []
    cls, _ = _patch_resend(mocker)

    # The live sender must not raise and must not hit ResendClient.
    await send_run_completed(fake_pool, 'missing')

    cls.assert_not_called()


# ---------------------------------------------------------------------------
# Wave 11 L-5 — missing template-context branches (send.py:117-121)
# ---------------------------------------------------------------------------


async def test_send_run_completed_short_circuits_when_user_has_no_email(
    mocker, fake_pool,
):
    """If the user-row has no email (rare: deleted auth.users row,
    legacy soft-delete), the sender must log + return without invoking
    ResendClient — sending to None would 400 from Resend and pollute the
    error dashboard."""
    # Arrange — row exists but email is null.
    fake_pool.conn.fetch_rows = [_row(email=None)]
    cls, _ = _patch_resend(mocker)

    # Act
    result = await send_run_completed(fake_pool, 'run-1')

    # Assert
    assert result is None
    cls.assert_not_called()
    # No emails_sent UPDATE either — audit reflects reality.
    updates = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'emails_sent' in sql
    ]
    assert updates == []


async def test_send_run_completed_propagates_template_render_failure(
    mocker, fake_pool, monkeypatch,
):
    """If the template renderer raises (e.g., missing format key), the
    exception must propagate — silently swallowing would leave the
    pipeline executor thinking the email succeeded."""
    # Arrange
    fake_pool.conn.fetch_rows = [_row()]
    _patch_resend(mocker)

    def boom(**_kwargs):
        raise KeyError('missing_template_var')

    monkeypatch.setattr(
        'api.services.email.send.render_run_completed', boom,
    )

    # Act / Assert
    import pytest
    with pytest.raises(KeyError, match='missing_template_var'):
        await send_run_completed(fake_pool, 'run-1')


# ---------------------------------------------------------------------------
# PR 5.1 / #153 — idempotency guard for the backfill script.
#
# Paid runs that completed during the RESEND_API_KEY outage never logged
# an emails_sent record, so the backfill script can simply iterate every
# paid+completed run and call send_run_completed for each. The guard
# below ensures runs that DID succeed don't get a duplicate notification.
# ---------------------------------------------------------------------------


async def test_send_run_completed_skips_when_already_sent_dict(mocker, fake_pool):
    """Idempotency: when emails_sent already has a run_completed entry
    (jsonb returned as dict by asyncpg), the sender no-ops without
    invoking ResendClient and without re-UPDATEing emails_sent."""
    fake_pool.conn.fetch_rows = [_row(emails_sent={
        'run_completed': {'ts': '2026-04-15T12:00:00+00:00', 'message_id': 'e_old'},
    })]
    cls, _ = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    cls.assert_not_called()
    updates = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'emails_sent' in sql
    ]
    assert updates == []


async def test_send_run_completed_skips_when_already_sent_str(mocker, fake_pool):
    """Same as above but emails_sent is returned as a JSON string (older
    asyncpg behaviour). _load_run_context normalises to dict before the
    guard reads it."""
    fake_pool.conn.fetch_rows = [_row(emails_sent=json.dumps({
        'run_completed': {'ts': '2026-04-15T12:00:00+00:00', 'message_id': 'e_old'},
    }))]
    cls, _ = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    cls.assert_not_called()


async def test_send_run_completed_resends_when_only_other_kinds_logged(
    mocker, fake_pool,
):
    """If emails_sent only has entries for other kinds (legacy or future
    keys), run_completed is still missing — so the send must proceed.
    Backfill safety: don't refuse a missing send just because the row is
    not entirely empty."""
    fake_pool.conn.fetch_rows = [_row(emails_sent={
        'paid_run_queued': {'ts': '2026-04-15T11:00:00+00:00', 'message_id': 'e_q'},
    })]
    cls, _ = _patch_resend(mocker)

    await send_run_completed(fake_pool, 'run-1')

    cls.assert_called_once()


async def test_send_run_completed_idempotent_under_double_call(mocker, fake_pool):
    """End-to-end idempotency: first call sends + logs; second call
    short-circuits because the fake row now reports emails_sent populated."""
    # First call — emails_sent is null, send goes through.
    fake_pool.conn.fetch_rows = [_row(emails_sent=None)]
    cls, client = _patch_resend(mocker, send_return='e_msg_first')

    await send_run_completed(fake_pool, 'run-1')
    assert client.send.await_count == 1

    # Second call — the operator (or backfill script) re-invokes for the
    # same run. Simulate the row state AFTER the first UPDATE landed.
    fake_pool.conn.reset_log()
    fake_pool.conn.fetch_rows = [_row(emails_sent={
        'run_completed': {'ts': '2026-04-15T12:00:00+00:00', 'message_id': 'e_msg_first'},
    })]
    await send_run_completed(fake_pool, 'run-1')

    # No second send.
    assert client.send.await_count == 1
    # No second UPDATE.
    updates = [
        (sql, args) for sql, args in fake_pool.conn.sql_log
        if 'UPDATE comparison_runs' in sql and 'emails_sent' in sql
    ]
    assert updates == []
    cls.assert_called_once()
