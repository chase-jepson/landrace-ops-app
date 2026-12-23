"""Public feature flag read endpoint.

Surface: GET /api/public-flags/{key}

Returns ``{"key": "...", "enabled": true|false}``. For any
unauthenticated client that needs to read a
runtime switch (the Next.js web app uses ``isFeatureEnabled``
directly via Supabase, so it does NOT consume this endpoint).

Security model:
  - Strict allowlist of keys. Only flags safe to expose to anon clients
    are listed; admin-internal flags would never be queryable here.
  - Cached for 60 seconds via ``api.services.feature_flags`` so a
    polling client costs the DB at most one read per minute.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException

from api.db import get_pool
from api.services.feature_flags import is_feature_enabled


router = APIRouter()


# Keys safe to expose unauthenticated. Keep this list
# short. NEVER add admin
# sentinel flags (audit gates, internal toggles).
_PUBLIC_FLAG_KEYS = frozenset({
    'disable_paid_runs',
    'disable_new_signups',
})


@router.get('/api/public-flags/{key}')
async def get_public_flag(key: str, pool=Depends(get_pool)) -> dict:
    if key not in _PUBLIC_FLAG_KEYS:
        raise HTTPException(
            404, {'error': 'unknown_flag', 'code': 'flag_not_public'},
        )
    enabled = await is_feature_enabled(pool, key)
    return {'key': key, 'enabled': enabled}
