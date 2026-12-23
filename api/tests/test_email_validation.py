"""Tests for api.services.email_validation.validate_email_with_mx (Plan 32-11 Task 1).

Monkeypatches `email_validator.validate_email` in every test so MX lookups
never hit the network.
"""
from __future__ import annotations

from types import SimpleNamespace

from api.services import email_validation


def test_syntactic_fail_returns_false_and_message():
    ok, msg = email_validation.validate_email_with_mx('not-an-email')
    assert ok is False
    assert isinstance(msg, str) and msg  # non-empty


def test_mx_fail_returns_false_with_error_message(monkeypatch):
    from email_validator import EmailNotValidError

    def _raise(email, check_deliverability):
        raise EmailNotValidError(
            'The domain name example-nonexistent-xyz.com does not exist.'
        )

    monkeypatch.setattr(
        'api.services.email_validation.validate_email', _raise,
    )
    ok, msg = email_validation.validate_email_with_mx('user@example-nonexistent-xyz.com')
    assert ok is False
    assert 'example-nonexistent-xyz.com' in msg
    assert 'does not exist' in msg


def test_success_returns_normalized(monkeypatch):
    def _ok(email, check_deliverability):
        # Signal to the test that check_deliverability=True was forwarded.
        assert check_deliverability is True
        return SimpleNamespace(normalized='owner@example.com')

    monkeypatch.setattr(
        'api.services.email_validation.validate_email', _ok,
    )
    ok, normalized = email_validation.validate_email_with_mx('owner@example.com')
    assert ok is True
    assert normalized == 'owner@example.com'


def test_normalization_lowercases_domain(monkeypatch):
    def _ok(email, check_deliverability):
        return SimpleNamespace(normalized='owner@example.com')

    monkeypatch.setattr(
        'api.services.email_validation.validate_email', _ok,
    )
    ok, normalized = email_validation.validate_email_with_mx('Owner@Example.com')
    assert ok is True
    assert normalized == 'owner@example.com'


def test_empty_string_returns_false_without_raising():
    ok, msg = email_validation.validate_email_with_mx('')
    assert ok is False
    assert isinstance(msg, str) and msg
