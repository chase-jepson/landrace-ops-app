"""Unit tests for api/services/payments/pricing.py.

Covers the uncovered lines from the Phase 4 baseline:
  - Lines 65-68: format_dollars() non-whole-dollar fallback (cents % 100 != 0)
  - Lines 78+:   public_pricing_payload() shape + values
"""
from __future__ import annotations

import pytest

from api.services.payments.pricing import (
    INDIVIDUAL_COURSE_CENTS,
    MARKET_SCAN_FIRST_PAID_CENTS,
    MARKET_SCAN_RERUN_CENTS,
    ORG_COURSE_CENTS,
    format_dollars,
    public_pricing_payload,
)


# ---------------------------------------------------------------------------
# format_dollars
# ---------------------------------------------------------------------------


def test_format_dollars_whole_dollar_amounts() -> None:
    """Clean multiples of 100 cents return no decimal places."""
    assert format_dollars(4900) == "$49"
    assert format_dollars(1000) == "$10"
    assert format_dollars(149900) == "$1,499"
    assert format_dollars(0) == "$0"


def test_format_dollars_non_whole_falls_back_to_two_decimals() -> None:
    """Cents that are not a multiple of 100 must produce a two-decimal label.

    This branch (line 65-68) covers the defensive fallback that keeps the
    label truthful if a future price is e.g. $4.99 (499 cents).
    """
    assert format_dollars(499) == "$4.99"
    assert format_dollars(1) == "$0.01"
    assert format_dollars(150) == "$1.50"


# ---------------------------------------------------------------------------
# public_pricing_payload
# ---------------------------------------------------------------------------


def test_public_pricing_payload_structure() -> None:
    """Payload includes all three top-level sections: individual_courses,
    org_tiers, and market_scan. Shape must be stable as a contract with the
    web frontend (lib/pricing/server.ts mirrors it)."""
    payload = public_pricing_payload()

    assert "currency" in payload
    assert payload["currency"] == "USD"
    assert "individual_courses" in payload
    assert "org_tiers" in payload
    assert "market_scan" in payload


def test_public_pricing_payload_individual_courses_match_constants() -> None:
    """Each entry in individual_courses must reflect the INDIVIDUAL_COURSE_CENTS
    constant exactly — drift between payload and constant is a billing bug."""
    payload = public_pricing_payload()
    for slug, expected_cents in INDIVIDUAL_COURSE_CENTS.items():
        entry = payload["individual_courses"][slug]
        assert entry["amount_cents"] == expected_cents, (
            f"individual_courses[{slug}] should be {expected_cents} cents"
        )
        assert entry["display"] == format_dollars(expected_cents)


def test_public_pricing_payload_org_tiers_match_constants() -> None:
    """org_tiers must reflect ORG_COURSE_CENTS exactly."""
    payload = public_pricing_payload()
    for tier, expected_cents in ORG_COURSE_CENTS.items():
        entry = payload["org_tiers"][tier]
        assert entry["amount_cents"] == expected_cents
        assert entry["display"] == format_dollars(expected_cents)


def test_public_pricing_payload_market_scan_values() -> None:
    """market_scan.first_paid and market_scan.rerun must match the module constants."""
    payload = public_pricing_payload()
    ms = payload["market_scan"]

    assert ms["first_paid"]["amount_cents"] == MARKET_SCAN_FIRST_PAID_CENTS
    assert ms["rerun"]["amount_cents"] == MARKET_SCAN_RERUN_CENTS


def test_public_pricing_payload_each_entry_has_display_label() -> None:
    """Every entry in the payload must have both amount_cents (int) and
    display (str starting with '$') — regression guard for the web UI."""
    payload = public_pricing_payload()

    all_entries = (
        list(payload["individual_courses"].values())
        + list(payload["org_tiers"].values())
        + [payload["market_scan"]["first_paid"], payload["market_scan"]["rerun"]]
    )

    for entry in all_entries:
        assert isinstance(entry["amount_cents"], int), f"amount_cents not int: {entry}"
        assert isinstance(entry["display"], str), f"display not str: {entry}"
        assert entry["display"].startswith("$"), f"display not $-prefixed: {entry}"
