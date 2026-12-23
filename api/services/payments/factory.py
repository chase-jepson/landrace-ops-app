"""Single entry-point for callers that need a PaymentProcessor."""
from __future__ import annotations

import os

from .authorize_net import AuthorizeNetProcessor
from .processor import PaymentProcessor


def get_processor() -> PaymentProcessor:
    """Return the configured processor instance.

    PAYMENT_PROCESSOR is a forward-compat hook: adding a second processor
    later is one new file (concrete impl) + one new branch here. No call
    site changes.
    """
    name = os.environ.get('PAYMENT_PROCESSOR', 'authorize_net')
    if name == 'authorize_net':
        return AuthorizeNetProcessor()
    raise RuntimeError(f'unknown PAYMENT_PROCESSOR: {name}')
