"""Cannabis Industry public read API — FastAPI entrypoint.

Every router mounts here. Responses are Pydantic-validated
against ``api.schemas.public_api`` (D-24 FLAT product shape enforced).

CORS: literal allowlist for the main domain pair + a SCOPED regex for the
Cloudflare Pages preview slug (W12 — ``landraceops-web-*.pages.dev``).

Phase 32 (Plan 32-04): the ``lifespan`` imported below now ALSO boots the
Procrastinate queue worker in the same asyncio task tree (concurrency=1,
queue='comparisons'). Disable on web-only dynos with
``PROCRASTINATE_WORKER_ENABLED=false``. The ``/health`` endpoint is
unchanged — it only checks the asyncpg pool.
"""
from __future__ import annotations

import logging
import os
import re
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.middleware import SlowAPIMiddleware

from api.client_ip import client_ip
from api.db import get_pool, lifespan
from api.routers import (
    academy_checkout,
    admin as admin_router,
    admin_export,
    admin_runs,
    brands,
    cert_png,
    compare,
    dispensaries,
    internal as internal_router,
    packets,
    payments,
    pricing as pricing_router,
    products,
    public_flags,
    reference_guides,
    stats,
    strains,
    taxonomy,
    trivia,
)

_CORS_ENV = os.environ.get(
    'API_CORS_ALLOW_ORIGINS',
    'https://landraceops.com,https://www.landraceops.com',
)
_ENV_ORIGINS = [o.strip() for o in _CORS_ENV.split(',') if o.strip()]
# Local development origins count only outside production. RAILWAY_ENVIRONMENT
# or ENV marks production.
_IS_PROD = (
    os.environ.get('RAILWAY_ENVIRONMENT', '').lower() == 'production'
    or os.environ.get('ENV', '').lower() == 'production'
)
_DEV_ORIGINS = (
    [] if _IS_PROD else ['http://localhost:3000', 'http://127.0.0.1:3000']
)
CORS_ORIGINS = list(dict.fromkeys(_ENV_ORIGINS + _DEV_ORIGINS))

# Issue #10: slowapi-based per-IP rate limiter.
def _rate_limit_key(request: Request) -> str:
    return client_ip(request) or 'unknown'


limiter = Limiter(
    key_func=_rate_limit_key,
    # 30 req/min/IP applied as the default for every route. Per-route
    # overrides can be added via @limiter.limit('60/minute') decorators.
    default_limits=['30/minute'],
    # Allow tests to disable the limiter via env var. Tests run in
    # asyncio_mode='auto' and would otherwise hit the limit on the 31st
    # call within a minute when fixtures share a session.
    enabled=os.environ.get('SLOWAPI_ENABLED', '1') != '0',
)

app = FastAPI(
    title='Cannabis Industry Public API',
    version='0.1.0',
    lifespan=lifespan,
)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(SlowAPIMiddleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    # W12 — scoped to our project slug so arbitrary pages.dev origins don't
    # slip through. Preview builds emit landraceops-web-<slug>.pages.dev.
    allow_origin_regex=r'https://landraceops-web-[a-z0-9-]+\.pages\.dev',
    # POST: /api/compare/ingest/dispensary, /api/compare/runs.
    # OPTIONS is the CORS preflight trigger.
    allow_methods=['GET', 'POST', 'OPTIONS'],
    allow_headers=['*'],
    # Phase 32 web-next/lib/compare/api.ts sends `credentials: "include"` so
    # the browser attaches the Supabase session cookie on paid-run routes.
    # Without this flag the browser silently rejects every preflighted
    # compare-API response and the wizard shows "Search failed".
    allow_credentials=True,
    max_age=86400,
)

# ---------------------------------------------------------------------------
# Origin/Referer CSRF defense.
#
# Browser-driven cross-site state-changing requests (top-level form POST,
# fetch with credentials) always carry an Origin or Referer per the Fetch
# spec. We reject any POST whose Origin/Referer is not in the CORS
# allowlist, with two carve-outs:
#   - /api/payments/authorize-net/webhook is invoked by Authorize.net
#     from the internet (no browser, no Origin header). Signature
#     verification protects this route — see api/routers/payments.py.
#   - Server-to-server callers (e.g. curl, a background
#     fetch with `credentials: "omit"`) send no Origin and no Referer,
#     and we do not require either when both are absent (no browser
#     equals no CSRF attack vector). The Bearer token + Supabase JWT
#     verification is the only auth source on these routes anyway.
# ---------------------------------------------------------------------------

_PREVIEW_ORIGIN_RE = re.compile(r'^https://landraceops-web-[a-z0-9-]+\.pages\.dev$')
_CSRF_EXEMPT_PATHS = {'/api/payments/authorize-net/webhook'}
_ALLOWED_ORIGINS = set(CORS_ORIGINS)


def _is_allowed_origin(origin: str | None) -> bool:
    if not origin:
        return False
    if origin in _ALLOWED_ORIGINS:
        return True
    return bool(_PREVIEW_ORIGIN_RE.match(origin))


@app.middleware('http')
async def _csrf_origin_guard(request: Request, call_next):
    if request.method not in ('POST', 'PUT', 'PATCH', 'DELETE'):
        return await call_next(request)
    if request.url.path in _CSRF_EXEMPT_PATHS:
        return await call_next(request)
    origin = request.headers.get('origin')
    referer = request.headers.get('referer')
    # No browser context → server-to-server caller. Bearer-token auth on
    # downstream handlers gates these. Skip the origin check.
    if not origin and not referer:
        return await call_next(request)
    # Prefer Origin (server-set, cannot be tampered with by JS in a
    # cross-origin sense). Fall back to Referer's origin component when
    # Origin is missing (some legacy form submissions only send Referer).
    candidate = origin
    if not candidate and referer:
        try:
            parsed = urlparse(referer)
            if parsed.scheme and parsed.netloc:
                candidate = f'{parsed.scheme}://{parsed.netloc}'
        except (ValueError, TypeError):
            candidate = None
    if not _is_allowed_origin(candidate):
        return JSONResponse(
            status_code=403,
            content={
                'error': 'forbidden_origin',
                'code': 'csrf_origin_mismatch',
            },
        )
    return await call_next(request)

app.include_router(products.router)
app.include_router(brands.router)
app.include_router(strains.router)
app.include_router(dispensaries.router)
app.include_router(taxonomy.router)
app.include_router(reference_guides.router)
app.include_router(packets.router)
app.include_router(stats.router)
app.include_router(public_flags.router)
# Single source of truth for client-facing prices. Lets the paywall and
# pricing pages render the same cents amount the server actually charges,
# so the displayed number can never drift from the checkout amount.
app.include_router(pricing_router.router)
app.include_router(compare.router)
# Phase 36: payments router replaces stripe_webhook. Webhooks are PUBLIC,
# verification is the auth gate. Per-processor routes — no shared dispatcher.
app.include_router(payments.router)
# Plan 32-15: admin runs surface — 5 endpoints under /api/admin/runs/*, each
# gated by require_admin (user_profiles.role='admin'). Non-admins get 403.
app.include_router(admin_runs.router)
# Plan 33-09: admin read-side surface — KPIs + paginated events/errors/audit/users
# under /api/admin/*. Each route depends on api.auth.require_admin (two-tier
# JWT user_role claim → DB fallback). No service_role usage (D-11).
app.include_router(admin_router.router)
# Plan 33-18: admin streaming CSV export — GET /api/admin/export/{resource}
# for events / errors / users / runs / audit / alerts. Streams via asyncpg
# COPY (SELECT ...) TO STDOUT WITH CSV HEADER; full result set never lives
# in Python memory. Hard LIMIT 100000 per resource caps DoS surface.
app.include_router(admin_export.router)
# Plan 30.1-01 + Phase 36: academy checkout — POST /api/academy/checkout mints a
# hosted-form checkout session for the 12 academy SKUs (10 individual courses +
# 2 org tiers) via the configured payment processor (currently Authorize.net,
# routed through api.services.payments.factory.get_processor()). MSO is rejected
# (mailto-only per OAR-04). Auth via Bearer token.
app.include_router(academy_checkout.router)
# Trivia Phase 3.1: POST /api/trivia/rooms (host creates a room). Players join
# via /api/trivia/rooms/{code}/join (added in a later task). All game-state
# transitions go through this router so the FastAPI service stays the single
# source of truth for scoring and team-assignment validity.
app.include_router(trivia.router)
# Plan 30.1-06 (post-deploy fix): public certificate PNG renderer. The
# Next.js /api/cert/[id]/png route 302-redirects here so OG crawlers and
# share previews resolve to a real image. Pillow renders on Railway because
# OpenNext on Cloudflare Workers rejects the @vercel/og edge runtime.
app.include_router(cert_png.router)
# Phase 36 D5 (P5.4 carry-over): /api/internal/* — cron-triggered task
# defer endpoints. Auth is a shared X-Internal-Secret header matched
# against INTERNAL_CRON_SECRET env. Required because procrastinate has
# no native scheduler. See docs/operations/cron-triggers.md.
app.include_router(internal_router.router)


@app.get('/health')
async def health():
    """Liveness + DB reachability probe. Railway healthcheckPath points here."""
    try:
        pool = get_pool()
        async with pool.acquire() as conn:
            v = await conn.fetchval('SELECT 1')
        return {'status': 'ok', 'db': 'reachable' if v == 1 else 'down'}
    except Exception:  # pragma: no cover - defensive
        logging.getLogger('api.health').exception('health check failed')
        return {'status': 'degraded', 'db': 'unreachable'}
