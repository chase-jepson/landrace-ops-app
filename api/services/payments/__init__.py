"""Processor-agnostic payment integration package (Phase 36).

Public surface:
  - PaymentProcessor (Protocol)
  - CheckoutSession / ProcessorEvent / RefundResult (value types)
  - WebhookVerificationError
  - get_processor() (factory.py)
"""

from .processor import (
    CheckoutSession,
    EventType,
    PaymentProcessor,
    ProcessorEvent,
    RefundResult,
    WebhookVerificationError,
)

__all__ = [
    'CheckoutSession',
    'EventType',
    'PaymentProcessor',
    'ProcessorEvent',
    'RefundResult',
    'WebhookVerificationError',
]
