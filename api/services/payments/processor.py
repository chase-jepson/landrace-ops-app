"""Processor-agnostic payment Protocol + value types (Phase 36).

Every concrete processor implementation (AuthorizeNetProcessor today,
others later) implements this Protocol. Callers never import a concrete
class directly — they go through factory.get_processor().

Design notes:
  - Money is always cents (int), never float. Currency is parameterized
    but USD is the only configured value today.
  - Webhook verification + parsing is one method (verify_webhook) because
    the two are inseparable for security: parsing an unverified payload
    is a vulnerability. The method either returns a verified event or
    raises WebhookVerificationError.
  - RefundResult carries success + structured error fields so /admin/revenue
    can surface 'wrong last-4' / 'already refunded' / 'network failure'
    distinctly.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal, Protocol, runtime_checkable


@dataclass(frozen=True)
class CheckoutSession:
    """Returned by create_checkout_session."""
    external_session_id: str
    checkout_url: str


# Normalized event-type vocabulary. Concrete processors map their native
# event names onto these — Authorize.net's
# `net.authorize.payment.authcapture.created` → 'payment.captured', etc.
EventType = Literal[
    'payment.captured',
    'payment.refunded',
    'payment.failed',
]


@dataclass(frozen=True)
class ProcessorEvent:
    """Verified, parsed webhook event in normalized form."""
    processor: str
    external_event_id: str
    event_type: EventType
    external_session_id: str | None
    external_payment_id: str | None
    amount_cents: int | None
    card_last4: str | None
    metadata: dict[str, str]


@dataclass(frozen=True)
class RefundResult:
    """Returned by refund(). On failure, error_code is a stable string the
    admin UI can switch on; error_message is human-readable for display."""
    success: bool
    external_refund_id: str | None = None
    error_code: str | None = None
    error_message: str | None = None


class WebhookVerificationError(Exception):
    """Raised by verify_webhook when signature mismatches or payload is malformed."""


@runtime_checkable
class PaymentProcessor(Protocol):
    """Concrete implementations live in the same package."""

    @property
    def name(self) -> str:
        """Stable processor identifier (e.g. 'authorize_net'). Persisted
        on payments.processor."""
        ...

    async def create_checkout_session(
        self,
        *,
        amount_cents: int,
        currency: str,
        metadata: dict[str, str],
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession:
        ...

    async def verify_webhook(
        self,
        *,
        raw_body: bytes,
        signature_header: str,
    ) -> ProcessorEvent:
        """Returns a verified, parsed event. Raises WebhookVerificationError
        on signature mismatch, malformed payload, or unsupported event type."""
        ...

    async def refund(
        self,
        *,
        external_payment_id: str,
        amount_cents: int,
        card_last4: str,
        reason: str,
    ) -> RefundResult:
        ...
