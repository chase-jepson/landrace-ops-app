"""Phase 30.1: POST /api/academy/checkout (Phase 36 swap to abstraction).

Two flows in one endpoint, branched by request body shape:
  - individual: {"course_slug": "role-front-of-house"}
  - org:        {"plan_tier": "single-store", "org_name": "Acme", "org_domains": ["acme.com"]}

MSO is rejected (mailto-only). core-cannabis is rejected (free).

Phase 36: routes through api.services.payments.factory.get_processor()
instead of Stripe directly. Per-course amount lives in env vars now
(replacing the deleted stripe-skus.json sidecar). Org tier amounts are
also env-driven.
"""
from __future__ import annotations

import os
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator

from api.auth import current_user
from api.db import get_pool
from api.services.feature_flags import is_feature_enabled
from api.services.payments.factory import get_processor
from api.services.payments.pricing import (
    INDIVIDUAL_COURSE_CENTS,
    ORG_COURSE_CENTS,
)

router = APIRouter()

PUBLIC_BASE_URL = os.environ.get(
    'NEXT_PUBLIC_SITE_URL',
    'https://landraceops.com',
).rstrip('/')


class CheckoutRequest(BaseModel):
    course_slug: str | None = None
    plan_tier: Literal['single-store', 'multi-store'] | None = None
    org_name: str | None = Field(default=None, min_length=2, max_length=200)
    org_domains: list[str] | None = None

    @field_validator('org_domains')
    @classmethod
    def validate_domains(cls, v: list[str] | None) -> list[str] | None:
        if v is None:
            return None
        if not (1 <= len(v) <= 3):
            raise ValueError('org_domains must have 1 to 3 entries')
        for d in v:
            if '@' in d or ' ' in d or len(d) > 253 or '.' not in d:
                raise ValueError(f'invalid domain: {d}')
        return [d.lower().strip() for d in v]


class CheckoutResponse(BaseModel):
    checkout_url: str


@router.post('/api/academy/checkout', response_model=CheckoutResponse)
async def create_academy_checkout(
    body: CheckoutRequest,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> CheckoutResponse:
    if not await is_feature_enabled(pool, 'payments_enabled'):
        raise HTTPException(
            status_code=503,
            detail={'error': 'payments_disabled', 'code': 'payments_disabled'},
        )
    user_id = user['id']

    # Branch: individual purchase
    if body.course_slug is not None:
        if body.course_slug == 'core-cannabis':
            raise HTTPException(
                status_code=400, detail={'error': 'core_cannabis_is_free'},
            )
        amount_cents = INDIVIDUAL_COURSE_CENTS.get(body.course_slug)
        if amount_cents is None:
            raise HTTPException(
                status_code=400, detail={'error': 'unknown_course_slug'},
            )

        # Look up course_id by slug for the payments.course_id FK.
        async with pool.acquire() as conn:
            course = await conn.fetchrow(
                'SELECT id FROM public.courses WHERE slug = $1',
                body.course_slug,
            )
        if course is None:
            raise HTTPException(
                status_code=400, detail={'error': 'unknown_course_slug'},
            )
        course_id = str(course['id'])

        metadata = {
            'user_id': str(user_id),
            'course_slug': body.course_slug,
            'course_id': course_id,
            'sku_kind': 'individual',
        }
        success_url = f'{PUBLIC_BASE_URL}/operations-academy/{body.course_slug}?welcome=1'
        cancel_url = f'{PUBLIC_BASE_URL}/pricing'

        proc = get_processor()
        session = await proc.create_checkout_session(
            amount_cents=amount_cents,
            currency='USD',
            metadata=metadata,
            success_url=success_url,
            cancel_url=cancel_url,
        )

        async with pool.acquire() as conn:
            await conn.execute(
                '''
                INSERT INTO payments (
                    user_id, course_id, processor, external_session_id,
                    amount_cents, currency, status
                )
                VALUES ($1::uuid, $2::uuid, $3, $4, $5, 'USD', 'pending')
                ''',
                user_id, course_id, proc.name,
                session.external_session_id, amount_cents,
            )

        return CheckoutResponse(checkout_url=session.checkout_url)

    # Branch: organization purchase
    if body.plan_tier in ('single-store', 'multi-store'):
        if not body.org_name or not body.org_domains:
            raise HTTPException(
                status_code=400,
                detail={'error': 'org_name_and_domains_required'},
            )
        amount_cents = ORG_COURSE_CENTS[body.plan_tier]

        metadata = {
            'user_id': str(user_id),
            'plan_tier': body.plan_tier,
            'org_name': body.org_name,
            'org_domains': ','.join(body.org_domains),
            'sku_kind': 'org',
        }
        success_url = f'{PUBLIC_BASE_URL}/operations-academy?welcome=org'
        cancel_url = f'{PUBLIC_BASE_URL}/pricing'

        proc = get_processor()
        session = await proc.create_checkout_session(
            amount_cents=amount_cents,
            currency='USD',
            metadata=metadata,
            success_url=success_url,
            cancel_url=cancel_url,
        )

        # The buyer gets the form only after the pending payment is saved. The
        # plan starts when the webhook reports the payment.
        async with pool.acquire() as conn:
            async with conn.transaction():
                org_id = await _org_for_buyer(conn, user_id, body.org_name, body.org_domains)
                await conn.execute(
                    '''
                    INSERT INTO payments (
                        user_id, org_id, processor, external_session_id,
                        amount_cents, currency, status, org_plan_tier
                    )
                    VALUES ($1::uuid, $2::uuid, $3, $4, $5, 'USD', 'pending', $6)
                    ''',
                    user_id, org_id, proc.name,
                    session.external_session_id, amount_cents, body.plan_tier,
                )
        return CheckoutResponse(checkout_url=session.checkout_url)

    raise HTTPException(
        status_code=400,
        detail={'error': 'missing_course_slug_or_plan_tier'},
    )


async def _org_for_buyer(conn, user_id: str, name: str, domains: list[str]) -> str:
    """The organization that the buyer manages, or a new one without a plan.

    A user manages at most one organization. New domains start unverified, so
    they do not let anyone join.
    """
    existing = await conn.fetchrow(
        'SELECT org_id FROM organization_admins WHERE user_id = $1::uuid', user_id,
    )
    if existing is not None:
        return str(existing['org_id'])
    org = await conn.fetchrow(
        'INSERT INTO organizations (name) VALUES ($1) RETURNING id', name,
    )
    org_id = str(org['id'])
    await conn.execute(
        'INSERT INTO organization_admins (org_id, user_id) VALUES ($1::uuid, $2::uuid)',
        org_id, user_id,
    )
    await conn.execute(
        'INSERT INTO organization_domains (org_id, domain) SELECT $1::uuid, unnest($2::text[])',
        org_id, domains,
    )
    await conn.execute('SELECT public.seed_org_default_roles($1::uuid)', org_id)
    return org_id
