"""Tests that exercise the unused FakeProcessor surface (Wave 11 L-2).

Audit L-2 flagged ``FakeProcessor.refund``, ``checkout_queue``, and
``refund_queue`` as defined-but-unreferenced. Deletion was considered, but:

  - ``refund`` is part of the ``PaymentProcessor`` Protocol contract
    (test_processor_protocol.py:21). Removing it would make
    ``FakeProcessor`` not satisfy the Protocol, breaking
    ``runtime_checkable`` instance checks if any test ever adds one.

  - ``checkout_queue`` / ``refund_queue`` exist for symmetry with
    ``event_queue`` so future tests can script multi-call sequences
    without rebuilding the helper.

The cleanest fix is to lock in the contract with a small test suite
rather than delete. These tests fail loudly if a future refactor breaks
the scripted-response pattern.
"""
from __future__ import annotations

import pytest

from api.services.payments.processor import (
    CheckoutSession,
    PaymentProcessor,
    RefundResult,
)
from api.tests.services.payments.fakes import FakeProcessor


def test_fake_processor_satisfies_payment_processor_protocol() -> None:
    """``runtime_checkable`` Protocol — must isinstance-check OK."""
    proc = FakeProcessor()
    assert isinstance(proc, PaymentProcessor)


@pytest.mark.asyncio
async def test_create_checkout_session_default_returns_canned_session() -> None:
    # Arrange
    proc = FakeProcessor()

    # Act
    session = await proc.create_checkout_session(
        amount_cents=1000,
        currency='USD',
        metadata={'run_id': 'r1'},
        success_url='https://example.com/s',
        cancel_url='https://example.com/c',
    )

    # Assert
    assert session.external_session_id == 'fake_token'
    assert session.checkout_url == 'https://fake/checkout'
    # Call recorded.
    assert len(proc.calls.create_checkout_session) == 1
    assert proc.calls.create_checkout_session[0]['amount_cents'] == 1000


@pytest.mark.asyncio
async def test_create_checkout_session_uses_queued_session_when_present() -> None:
    """``checkout_queue`` lets tests script multi-call sequences."""
    # Arrange
    proc = FakeProcessor()
    proc.checkout_queue.append(CheckoutSession(
        external_session_id='custom-1',
        checkout_url='https://custom/1',
    ))
    proc.checkout_queue.append(CheckoutSession(
        external_session_id='custom-2',
        checkout_url='https://custom/2',
    ))

    # Act
    first = await proc.create_checkout_session(
        amount_cents=1, currency='USD', metadata={},
        success_url='', cancel_url='',
    )
    second = await proc.create_checkout_session(
        amount_cents=2, currency='USD', metadata={},
        success_url='', cancel_url='',
    )
    third = await proc.create_checkout_session(
        amount_cents=3, currency='USD', metadata={},
        success_url='', cancel_url='',
    )

    # Assert: queue drains FIFO, falls back to canned default after.
    assert first.external_session_id == 'custom-1'
    assert second.external_session_id == 'custom-2'
    assert third.external_session_id == 'fake_token'


@pytest.mark.asyncio
async def test_refund_default_returns_success_result() -> None:
    # Arrange
    proc = FakeProcessor()

    # Act
    result = await proc.refund(
        external_payment_id='pay-1',
        amount_cents=1000,
        card_last4='1111',
        reason='customer_request',
    )

    # Assert
    assert result.success is True
    assert result.external_refund_id == 'fake_refund'
    # Call recorded.
    assert len(proc.calls.refund) == 1
    assert proc.calls.refund[0]['external_payment_id'] == 'pay-1'
    assert proc.calls.refund[0]['amount_cents'] == 1000
    assert proc.calls.refund[0]['reason'] == 'customer_request'


@pytest.mark.asyncio
async def test_refund_uses_queued_result_when_present() -> None:
    """``refund_queue`` lets tests script failure scenarios."""
    # Arrange
    proc = FakeProcessor()
    proc.refund_queue.append(RefundResult(
        success=False,
        error_code='card_mismatch',
        error_message='card last 4 does not match',
    ))

    # Act
    result = await proc.refund(
        external_payment_id='pay-1',
        amount_cents=500,
        card_last4='9999',
        reason='admin_initiated',
    )

    # Assert
    assert result.success is False
    assert result.error_code == 'card_mismatch'
    assert result.error_message == 'card last 4 does not match'
