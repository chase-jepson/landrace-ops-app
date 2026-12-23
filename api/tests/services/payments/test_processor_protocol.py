"""Static + runtime checks that the Protocol is well-formed and stable.

Cheap regression guard: if anyone removes or renames a method on the Protocol,
this test fails before any concrete implementation drifts.
"""
from __future__ import annotations

from api.services.payments.processor import (
    CheckoutSession,
    EventType,
    PaymentProcessor,
    ProcessorEvent,
    RefundResult,
    WebhookVerificationError,
)


def test_protocol_has_expected_methods():
    # `runtime_checkable` Protocols expose their methods on __dict__; the
    # Protocol itself isn't instantiable, so we inspect the class.
    expected = {'name', 'create_checkout_session', 'verify_webhook', 'refund'}
    actual = {n for n in dir(PaymentProcessor) if not n.startswith('_')}
    missing = expected - actual
    assert not missing, f'Protocol missing methods: {missing}'


def test_value_types_are_frozen_dataclasses():
    # Frozen so they're hashable and so concrete processors can't mutate
    # them after returning. Catches accidental @dataclass without frozen=True.
    import dataclasses

    for cls in (CheckoutSession, ProcessorEvent, RefundResult):
        assert dataclasses.is_dataclass(cls), f'{cls.__name__} must be a dataclass'
        params = cls.__dataclass_params__  # type: ignore[attr-defined]
        assert params.frozen is True, f'{cls.__name__} must be frozen'


def test_event_type_literal_values():
    # Sanity-check the normalized event vocabulary. If it grows, callers
    # that exhaustively-dispatch (handlers.py) need to update too.
    from typing import get_args
    assert set(get_args(EventType)) == {
        'payment.captured',
        'payment.refunded',
        'payment.failed',
    }


def test_refund_result_defaults():
    r = RefundResult(success=True, external_refund_id='ref_123')
    assert r.error_code is None
    assert r.error_message is None


def test_webhook_verification_error_is_exception():
    assert issubclass(WebhookVerificationError, Exception)
