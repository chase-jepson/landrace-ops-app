"""Unit tests for the short-lived PDF render-token signer/verifier."""
from __future__ import annotations

import time

import pytest

from api.services.pdf import render_token


@pytest.fixture(autouse=True)
def _set_secret(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv('PDF_RENDER_TOKEN_SECRET', 'test-secret-key')


def test_mint_then_verify_roundtrips_for_correct_run_id() -> None:
    token = render_token.mint_token('run-abc-123')
    assert render_token.verify_token(token, 'run-abc-123') is True


def test_verify_rejects_wrong_run_id() -> None:
    token = render_token.mint_token('run-abc-123')
    assert render_token.verify_token(token, 'run-xyz-999') is False


def test_verify_rejects_expired_token(monkeypatch: pytest.MonkeyPatch) -> None:
    real_time = time.time
    token = render_token.mint_token('run-abc-123', ttl_seconds=1)
    monkeypatch.setattr(time, 'time', lambda: real_time() + 10)
    assert render_token.verify_token(token, 'run-abc-123') is False


def test_verify_rejects_tampered_signature() -> None:
    token = render_token.mint_token('run-abc-123')
    payload, _sig = token.split('.', 1)
    tampered = f'{payload}.AAAA'
    assert render_token.verify_token(tampered, 'run-abc-123') is False


def test_verify_rejects_tampered_payload() -> None:
    token = render_token.mint_token('run-abc-123')
    _payload, sig = token.split('.', 1)
    tampered = f'AAAA.{sig}'
    assert render_token.verify_token(tampered, 'run-abc-123') is False


def test_verify_rejects_garbage_input() -> None:
    assert render_token.verify_token('not-a-token', 'run-abc-123') is False
    assert render_token.verify_token('', 'run-abc-123') is False
    assert render_token.verify_token('only-one-part', 'run-abc-123') is False


def test_mint_raises_when_secret_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv('PDF_RENDER_TOKEN_SECRET', raising=False)
    with pytest.raises(RuntimeError):
        render_token.mint_token('run-abc-123')
