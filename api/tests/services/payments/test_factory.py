"""Tests for api.services.payments.factory.get_processor (Wave 11 M-2).

The factory dispatches on ``PAYMENT_PROCESSOR`` env. Today only
``authorize_net`` is implemented; any other value raises. These tests
pin both the happy path and the unknown-processor error path so a future
``stripe``-branch addition has a working safety net.

Note on the audit ask: the audit text references a "Stripe branch" alongside
the unknown-processor error. Production code currently has only the
``authorize_net`` branch + the raise. There is no Stripe path to test.
The unknown-processor branch is exercised here; if a Stripe branch lands
later, mirror ``test_get_processor_returns_authorize_net_by_default``
with the new env value.
"""
from __future__ import annotations

import pytest

# Ensure import-time env is satisfied for AuthorizeNetProcessor module load.
import os
os.environ.setdefault('ANET_API_LOGIN_ID', 'fake_login')
os.environ.setdefault('ANET_TRANSACTION_KEY', 'fake_txn_key')
os.environ.setdefault('ANET_SIGNATURE_KEY', '0' * 64)
os.environ.setdefault('ANET_API_URL', 'https://test.example/anet')
os.environ.setdefault('ANET_HOSTED_FORM_URL', 'https://test.example/hosted')

from api.services.payments.authorize_net import AuthorizeNetProcessor
from api.services.payments.factory import get_processor


def test_get_processor_returns_authorize_net_by_default(monkeypatch: pytest.MonkeyPatch) -> None:
    # Arrange
    monkeypatch.delenv('PAYMENT_PROCESSOR', raising=False)

    # Act
    processor = get_processor()

    # Assert
    assert isinstance(processor, AuthorizeNetProcessor)
    assert processor.name == 'authorize_net'


def test_get_processor_explicit_authorize_net(monkeypatch: pytest.MonkeyPatch) -> None:
    # Arrange
    monkeypatch.setenv('PAYMENT_PROCESSOR', 'authorize_net')

    # Act
    processor = get_processor()

    # Assert
    assert isinstance(processor, AuthorizeNetProcessor)


def test_get_processor_raises_on_unknown_processor(monkeypatch: pytest.MonkeyPatch) -> None:
    """Unknown processor name must fail fast at the factory boundary so
    a typo in env doesn't silently land us in the default branch.
    """
    # Arrange
    monkeypatch.setenv('PAYMENT_PROCESSOR', 'paypal')

    # Act / Assert
    with pytest.raises(RuntimeError, match='unknown PAYMENT_PROCESSOR: paypal'):
        get_processor()


def test_get_processor_raises_on_empty_string(monkeypatch: pytest.MonkeyPatch) -> None:
    """Empty-string env explicitly set is NOT treated as unset — it falls
    through to the unknown-processor raise."""
    # Arrange
    monkeypatch.setenv('PAYMENT_PROCESSOR', '')

    # Act / Assert
    with pytest.raises(RuntimeError, match='unknown PAYMENT_PROCESSOR'):
        get_processor()
