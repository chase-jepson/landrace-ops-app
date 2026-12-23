"""Test double for PaymentProcessor.

Records every call + supports scripted return values so router-level tests
can drive a known-good processor without touching httpx or Authorize.net.
"""
from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from typing import Any

from api.services.payments.processor import (
    CheckoutSession,
    PaymentProcessor,
    ProcessorEvent,
    RefundResult,
    WebhookVerificationError,
)


@dataclass
class CallLog:
    """Records every method call against the FakeProcessor."""
    create_checkout_session: list[dict[str, Any]] = field(default_factory=list)
    verify_webhook: list[dict[str, Any]] = field(default_factory=list)
    refund: list[dict[str, Any]] = field(default_factory=list)


class FakeProcessor:
    """Implements PaymentProcessor with scripted responses + call recording.

    Defaults:
      - name='authorize_net' (so payments.processor checks pass)
      - create_checkout_session returns CheckoutSession(
          external_session_id='fake_token', checkout_url='https://fake/checkout'
        ) unless `checkout_queue` is populated.
      - verify_webhook returns the next ProcessorEvent off `event_queue`,
        or raises if `verify_should_raise` is True.
      - refund returns the next RefundResult off `refund_queue`, or
        RefundResult(success=True, external_refund_id='fake_refund').
    """

    def __init__(self) -> None:
        self.calls = CallLog()
        self.checkout_queue: deque[CheckoutSession] = deque()
        self.event_queue: deque[ProcessorEvent] = deque()
        self.refund_queue: deque[RefundResult] = deque()
        self.verify_should_raise: WebhookVerificationError | None = None

    @property
    def name(self) -> str:
        return 'authorize_net'

    async def create_checkout_session(
        self,
        *,
        amount_cents: int,
        currency: str,
        metadata: dict[str, str],
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession:
        self.calls.create_checkout_session.append({
            'amount_cents': amount_cents,
            'currency': currency,
            'metadata': metadata,
            'success_url': success_url,
            'cancel_url': cancel_url,
        })
        if self.checkout_queue:
            return self.checkout_queue.popleft()
        return CheckoutSession(
            external_session_id='fake_token',
            checkout_url='https://fake/checkout',
        )

    async def verify_webhook(
        self,
        *,
        raw_body: bytes,
        signature_header: str,
    ) -> ProcessorEvent:
        self.calls.verify_webhook.append({
            'raw_body': raw_body,
            'signature_header': signature_header,
        })
        if self.verify_should_raise is not None:
            raise self.verify_should_raise
        if not self.event_queue:
            raise AssertionError(
                'FakeProcessor.verify_webhook called with empty event_queue. '
                'Append a ProcessorEvent or set verify_should_raise.'
            )
        return self.event_queue.popleft()

    async def refund(
        self,
        *,
        external_payment_id: str,
        amount_cents: int,
        card_last4: str,
        reason: str,
    ) -> RefundResult:
        self.calls.refund.append({
            'external_payment_id': external_payment_id,
            'amount_cents': amount_cents,
            'card_last4': card_last4,
            'reason': reason,
        })
        if self.refund_queue:
            return self.refund_queue.popleft()
        return RefundResult(success=True, external_refund_id='fake_refund')
