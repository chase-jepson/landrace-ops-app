"""Public pricing endpoint — single source of truth for client surfaces.

Surface: GET /api/pricing

Returns the cents amounts (and pre-formatted dollar labels) for every
checkout the platform charges today. The web app's paywall and pricing
pages consume this so the displayed price never drifts from what the
server actually charges.

Processor-agnostic: the constants live in api.services.payments.pricing,
which has no dependency on any concrete processor module.
"""
from __future__ import annotations

from fastapi import APIRouter

from api.services.payments.pricing import public_pricing_payload


router = APIRouter()


@router.get('/api/pricing')
async def get_pricing() -> dict:
    """Return the public pricing payload. Cacheable; no auth required."""
    return public_pricing_payload()
