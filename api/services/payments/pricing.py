"""Single source of truth for all checkout amounts (cents).

Lives in api/services/payments so any router that mints a checkout session
can import without circular dependency on api/routers/*. The constants are
processor-agnostic — they describe what the business charges, not how the
charge is collected.

Public surface:
  - INDIVIDUAL_COURSE_CENTS — per-course-slug map for individual purchases
  - ORG_COURSE_CENTS        — per-tier map for organization purchases
  - MARKET_SCAN_FIRST_PAID_CENTS / MARKET_SCAN_RERUN_CENTS — Market Scan tiers
  - public_pricing_payload() — JSON-safe dict consumed by GET /api/pricing

Conventions:
  - Currency is USD across the board today; surfaced in the public payload
    so clients render a label rather than hardcode a $ sign.
  - core-cannabis is intentionally absent from INDIVIDUAL_COURSE_CENTS — it
    is free.
  - Display helpers (format_dollars) are server-side only so the API can
    return both the cents value and a pre-formatted label for UI use.
"""
from __future__ import annotations


# ---------------------------------------------------------------------------
# Operations Academy: individual course purchases
# ---------------------------------------------------------------------------

INDIVIDUAL_COURSE_CENTS: dict[str, int] = {
    'role-front-of-house': 4900,
    'role-back-of-house':  4900,
    'role-management':     7900,
    # core-cannabis is free — intentionally absent.
}


# ---------------------------------------------------------------------------
# Operations Academy: organization tiers
# ---------------------------------------------------------------------------

ORG_COURSE_CENTS: dict[str, int] = {
    'single-store': 49900,
    'multi-store':  149900,
}


# ---------------------------------------------------------------------------
# Market Scan: first paid run vs subsequent rerun on the same dispensary
# ---------------------------------------------------------------------------

MARKET_SCAN_FIRST_PAID_CENTS: int = 1000
MARKET_SCAN_RERUN_CENTS: int = 500


CURRENCY: str = 'USD'


def format_dollars(cents: int) -> str:
    """Return a no-decimal dollar label like '$49' or '$1,499'.

    Used in the public pricing payload so clients render the same string the
    paywall and pricing pages used to hardcode. Whole dollars only — every
    price in this module is a clean multiple of 100 cents.
    """
    if cents % 100 != 0:
        # Fall back to two-decimal form for any future non-whole price.
        return f'${cents / 100:,.2f}'
    return f'${cents // 100:,}'


def public_pricing_payload() -> dict:
    """Build the JSON body for GET /api/pricing.

    Returns a stable shape the web UI can consume without re-deriving any
    amount client-side. Adding a new course or tier is one entry in the
    constants above — the payload picks it up automatically.
    """
    return {
        'currency': CURRENCY,
        'individual_courses': {
            slug: {
                'amount_cents': cents,
                'display': format_dollars(cents),
            }
            for slug, cents in INDIVIDUAL_COURSE_CENTS.items()
        },
        'org_tiers': {
            tier: {
                'amount_cents': cents,
                'display': format_dollars(cents),
            }
            for tier, cents in ORG_COURSE_CENTS.items()
        },
        'market_scan': {
            'first_paid': {
                'amount_cents': MARKET_SCAN_FIRST_PAID_CENTS,
                'display': format_dollars(MARKET_SCAN_FIRST_PAID_CENTS),
            },
            'rerun': {
                'amount_cents': MARKET_SCAN_RERUN_CENTS,
                'display': format_dollars(MARKET_SCAN_RERUN_CENTS),
            },
        },
    }
