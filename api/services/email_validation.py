"""Email syntactic + MX deliverability check (D-29, RESEARCH Pattern 8).

Wraps the `email-validator` package. `check_deliverability=True` triggers a
live DNS MX lookup, which blocks throwaway domains that don't have working
mail infrastructure without requiring double-opt-in.

This function is sync because `email-validator` itself is sync and DNS
resolvers block. Async callers should wrap via `asyncio.to_thread(...)` so
the event loop stays responsive during the DNS round-trip.
"""
from __future__ import annotations

from email_validator import EmailNotValidError, validate_email


def validate_email_with_mx(email: str) -> tuple[bool, str]:
    """Return (True, normalized_email) on syntactic+MX success; (False, error_msg) otherwise.

    `check_deliverability=True` triggers DNS MX lookup. This is synchronous;
    callers should invoke via `asyncio.to_thread(...)` inside async routes if
    p95 matters.
    """
    try:
        result = validate_email(email, check_deliverability=True)
        return True, result.normalized
    except EmailNotValidError as exc:
        return False, str(exc)
