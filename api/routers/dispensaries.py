"""Dispensary list + CSV export + bulk GeoJSON (D-29, D-30, Pattern 6)."""
from __future__ import annotations

import asyncio
import csv
import gzip
import io
import json
import logging
import os
import time

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response, StreamingResponse

from api.cursor import decode_cursor, encode_cursor
from api.db import get_pool
from api.schemas import DayHours, DispensaryOut, PaginatedDispensaries
from api.services.sql_helpers import WhereBuilder

router = APIRouter()
log = logging.getLogger(__name__)


_D30_COLS = [
    'name', 'type', 'license_type', 'address', 'city', 'state',
    'zip_code', 'phone', 'website', 'latitude', 'longitude',
    'services',
]
_HOURS_COLS = [
    'hours_mon', 'hours_tue', 'hours_wed', 'hours_thu',
    'hours_fri', 'hours_sat', 'hours_sun',
]

# Map dispensary_hours.day_of_week values to short codes / column names.
# Both the list endpoint and the export endpoint loop over the same set of
# rows; keeping a single shared mapping avoids the two falling out of sync
# (review L-4).
_DAY_NAME_TO_SHORT = {
    'Sunday': 'sun', 'Monday': 'mon', 'Tuesday': 'tue',
    'Wednesday': 'wed', 'Thursday': 'thu', 'Friday': 'fri',
    'Saturday': 'sat',
}
_DAY_NAME_TO_HOURS_COL = {
    name: f'hours_{short}' for name, short in _DAY_NAME_TO_SHORT.items()
}

# Phase 3.2 review H-2: fail-safe row cap on the public unauthenticated
# bulk endpoints. The dispensaries table can be large; this
# cap is well above that but bounds the worst case if data 10x's, so a
# single cold-cache hit can't pin an asyncpg pool slot indefinitely.
_BULK_ROW_CAP = 50000


# Phase 36 P5.4 (api/01 H-4): process-local cache for the unfiltered
# geojson hot path. The full FeatureCollection is the public map's
# primary payload; rebuilding it from a full scan + json.dumps on
# every cold cache (downstream of Cloudflare's edge cache) holds an
# asyncpg connection slot for ~1-2s. We pre-build per process and
# serve from memory for ``_GEOJSON_CACHE_TTL`` seconds.
#
# This is the in-process equivalent of the nightly R2 build (now
# shipped — see api/routers/internal.py warm_geojson handler). The
# cache key is the (state, license_type) filter tuple; only the
# unfiltered case benefits in practice but the keying is general.
_GEOJSON_CACHE_TTL = 3600  # 1 hour — matches the public Cache-Control max-age
_geojson_cache: dict[tuple, tuple[float, bytes, bytes]] = {}
_geojson_cache_lock = asyncio.Lock()

# Phase 36 D5 — durable cache key in R2 for the unfiltered geojson.
# The nightly ``warm_geojson_cache`` procrastinate task writes here; the
# endpoint reads from here on cache miss before falling back to the
# in-process build. Filtered queries (state/license_type) skip R2 since
# they're rare and not worth pre-computing.
GEOJSON_R2_KEY = 'dispensaries/geojson/all.json.gz'


def _geojson_r2_enabled() -> bool:
    return os.environ.get('GEOJSON_R2_ENABLED', '1') == '1'


def _geojson_cache_key(state: list[str], license_type: list[str]) -> tuple:
    return (tuple(sorted(state)), tuple(sorted(license_type)))


@router.get('/api/dispensaries', response_model=PaginatedDispensaries)
async def list_dispensaries(
    cursor: str | None = None,
    offset: int | None = Query(None, ge=0),
    limit: int = Query(50, ge=1, le=200),
    search: str | None = None,
    state: list[str] = Query(default=[]),
    license_type: list[str] = Query(default=[]),
    city: str | None = None,
    pool=Depends(get_pool),
) -> PaginatedDispensaries:
    """Plan 29-14 (D-29-14-05): `state` and `license_type` accept repeated
    query params (e.g. `?license_type=medical&license_type=recreational`).
    Single-value callers keep working — FastAPI coerces a single `?x=Y`
    into `['Y']`.

    Plan 29-13: adds offset-based pagination. When `offset` is supplied, the
    response includes `total` (parallel COUNT when filters are active,
    pg_class.reltuples when unfiltered) so the /market-scan table pager can
    render a real page range. Cursor path unchanged so the map's bulk
    geojson fallback keeps working.

    Plan 29-13: excludes delivery-only listings unconditionally. Those rows
    (currently ~1.9K) add duplicates keyed to the same underlying brand
    without offering distinct storefront info. The `type` query param was
    dropped since the remaining rows are all storefronts/unclassified.
    """
    # Baseline filter: never include delivery-only listings. Tracked outside
    # WhereBuilder so the `has_filters` check below reflects USER-supplied
    # filters only (drives the COUNT(*) vs reltuples branch).
    wb = WhereBuilder()
    wb.add("d.type IS DISTINCT FROM 'delivery'")
    user_filter_count = 0

    if search:
        # Plan 29-13: typeahead partial match. Split on whitespace and
        # AND-match each term against the name — order-independent, so
        # "north example" matches "Example Store North". Falls back to a
        # single ILIKE when the query is a single word. Seq-scan cost is fine
        # (< 30ms) even for 3-4 ILIKE predicates ANDed together.
        terms = [t for t in search.strip().split() if t]
        for term in terms:
            wb.add('d.name ILIKE {}', f'%{term}%')
            user_filter_count += 1
    if state:
        wb.add('d.state = ANY({})', state)
        user_filter_count += 1
    if license_type:
        wb.add('d.license_type = ANY({})', license_type)
        user_filter_count += 1
    if city:
        wb.add('d.city = {}', city)
        user_filter_count += 1

    use_offset = offset is not None

    if cursor and not use_offset:
        c = decode_cursor(cursor)
        wb.add('(d.name, d.id) > ({}, {})', c['name'], c['id'])

    where, args = wb.build()
    # With ILIKE search, alphabetical order is still the most useful —
    # no meaningful relevance signal beyond that in a pure name match.
    order = 'ORDER BY d.name, d.id'

    # 2026-04-29 security followup: email and payment_methods dropped from
    # the public payload. They live on the row in Postgres but are no longer
    # surfaced through any API surface (PostgREST blocked via RLS column
    # grants in 20260429100000; FastAPI no longer selects them here).
    if use_offset:
        sql = f'''
            SELECT d.id, d.name, d.type, d.license_type, d.address, d.city,
                   d.state, d.zip_code, d.phone, d.website,
                   d.latitude, d.longitude, d.services
            FROM dispensaries d
            {where}
            {order}
            LIMIT {limit} OFFSET {offset}
        '''
        count_sql = f'SELECT COUNT(*) FROM dispensaries d {where}'
    else:
        sql = f'''
            SELECT d.id, d.name, d.type, d.license_type, d.address, d.city,
                   d.state, d.zip_code, d.phone, d.website,
                   d.latitude, d.longitude, d.services
            FROM dispensaries d
            {where}
            {order}
            LIMIT {limit + 1}
        '''

    import asyncio

    total: int | None = None
    if use_offset:
        has_filters = user_filter_count > 0
        if has_filters:
            count_query = count_sql
        else:
            count_query = (
                "SELECT reltuples::bigint FROM pg_class "
                "WHERE relname = 'dispensaries'"
            )

        async def _fetch():
            async with pool.acquire() as c:
                return await c.fetch(sql, *args)

        async def _count():
            async with pool.acquire() as c:
                if has_filters:
                    return await c.fetchval(count_query, *args)
                return await c.fetchval(count_query)

        # Phase 2.1 H-1: return_exceptions=True — same rationale as
        # api/routers/products.py:_fetch/_count. Row fetch failure is
        # fatal (it IS the response); count failure degrades total to
        # None so the UI can still paint the rows.
        rows_result, count_result = await asyncio.gather(
            _fetch(), _count(), return_exceptions=True,
        )
        if isinstance(rows_result, BaseException):
            raise rows_result
        rows = rows_result
        if isinstance(count_result, BaseException):
            log.warning(
                'list_dispensaries: count query failed, '
                'returning total=None: %s', count_result,
            )
            total = None
        else:
            total = int(count_result) if count_result is not None else None
    else:
        async with pool.acquire() as conn:
            rows = await conn.fetch(sql, *args)

    if use_offset:
        has_more = (offset + len(rows)) < (total or 0)
    else:
        has_more = len(rows) > limit
        rows = rows[:limit]

    # Nested hours: one query, group by dispensary_id
    hours_by_did: dict[str, dict[str, DayHours]] = {}
    if rows:
        ids = [r['id'] for r in rows]
        async with pool.acquire() as conn:
            hrows = await conn.fetch(
                '''
                SELECT dispensary_id, day_of_week, opens_at, closes_at, is_closed
                FROM dispensary_hours
                WHERE dispensary_id = ANY($1::text[])
                ''',
                ids,
            )
        for h in hrows:
            did = h['dispensary_id']
            dow = _DAY_NAME_TO_SHORT.get(h['day_of_week'], h['day_of_week'].lower()[:3])
            if h.get('is_closed'):
                hours_by_did.setdefault(did, {})[dow] = DayHours(open=None, close=None)
            else:
                hours_by_did.setdefault(did, {})[dow] = DayHours(
                    open=h.get('opens_at'), close=h.get('closes_at')
                )

    def _json_list(v, did=None):
        if v is None:
            return []
        if isinstance(v, list):
            return v
        if isinstance(v, str):
            import json as _json
            try:
                parsed = _json.loads(v)
                if isinstance(parsed, list):
                    return parsed
                # ECC silent-failure M-7: shape mismatch is a data-layer
                # warning, not an empty list silently.
                log.warning(
                    'dispensary_services_json_not_a_list did=%s sample=%r',
                    did, v[:80],
                )
                return []
            except Exception as exc:
                log.warning(
                    'dispensary_services_json_invalid did=%s err=%s sample=%r',
                    did, str(exc)[:120], v[:80],
                )
                return []
        return []

    data = [
        DispensaryOut(
            id=r['id'],
            name=r['name'],
            type=r.get('type'),
            license_type=r.get('license_type'),
            address=r.get('address'),
            city=r.get('city'),
            state=r.get('state'),
            zip_code=r.get('zip_code'),
            phone=r.get('phone'),
            website=r.get('website'),
            latitude=r.get('latitude'),
            longitude=r.get('longitude'),
            services=_json_list(r.get('services'), did=r['id']),
            hours=hours_by_did.get(r['id'], {}),
        )
        for r in rows
    ]

    next_cursor = None
    if not use_offset and has_more and data:
        last = rows[-1]
        next_cursor = encode_cursor({'name': last['name'], 'id': last['id']})

    return PaginatedDispensaries(
        data=data,
        next_cursor=next_cursor,
        has_more=has_more,
        total=total,
    )


@router.get('/api/dispensaries/export')
async def export_dispensaries(
    state: list[str] = Query(default=[]),
    license_type: list[str] = Query(default=[]),
    city: str | None = None,
    include_hours: bool = False,
    pool=Depends(get_pool),
) -> StreamingResponse:
    """D-29/D-30 CSV export — streams text/csv.

    Multi-value selection via repeated params:
      ?state=CA&state=CO
      ?license_type=Recreational&license_type=Medical
    ``include_hours=true`` appends hours_mon..hours_sun columns.

    Plan 29-13: excludes delivery-only listings (same rule as the list
    endpoint).
    """
    wb = WhereBuilder()
    wb.add("d.type IS DISTINCT FROM 'delivery'")
    if state:
        wb.add('d.state = ANY({})', state)
    if license_type:
        wb.add('d.license_type = ANY({})', license_type)
    if city:
        wb.add('d.city = {}', city)

    where, args = wb.build()
    # Phase 3.2 review H-2: fail-safe LIMIT on the unauthenticated bulk
    # CSV export endpoint. Stable ORDER BY makes the cap deterministic.
    sql = f'''
        SELECT d.id, d.name, d.type, d.license_type, d.address, d.city,
               d.state, d.zip_code, d.phone, d.website,
               d.latitude, d.longitude, d.services
        FROM dispensaries d
        {where}
        ORDER BY d.state, d.city, d.name
        LIMIT {_BULK_ROW_CAP}
    '''

    columns = list(_D30_COLS)
    if include_hours:
        columns += list(_HOURS_COLS)

    async def generate():
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(columns)
        yield buf.getvalue()
        buf.seek(0)
        buf.truncate()

        async with pool.acquire() as conn:
            rows = await conn.fetch(sql, *args)

            hours_map: dict[str, dict[str, str]] = {}
            if include_hours and rows:
                ids = [r['id'] for r in rows]
                hrows = await conn.fetch(
                    '''
                    SELECT dispensary_id, day_of_week, opens_at, closes_at, is_closed
                    FROM dispensary_hours
                    WHERE dispensary_id = ANY($1::text[])
                    ''',
                    ids,
                )
                for h in hrows:
                    col = _DAY_NAME_TO_HOURS_COL.get(h['day_of_week'])
                    if not col:
                        continue
                    if h.get('is_closed'):
                        val = 'closed'
                    else:
                        val = f"{h.get('opens_at') or ''}-{h.get('closes_at') or ''}"
                    hours_map.setdefault(h['dispensary_id'], {})[col] = val

            for r in rows:
                row_out = [
                    r.get('name') or '',
                    r.get('type') or '',
                    r.get('license_type') or '',
                    r.get('address') or '',
                    r.get('city') or '',
                    r.get('state') or '',
                    r.get('zip_code') or '',
                    r.get('phone') or '',
                    r.get('website') or '',
                    r.get('latitude') if r.get('latitude') is not None else '',
                    r.get('longitude') if r.get('longitude') is not None else '',
                    _stringify(r.get('services')),
                ]
                if include_hours:
                    h_for_row = hours_map.get(r['id'], {})
                    for col in _HOURS_COLS:
                        row_out.append(h_for_row.get(col, ''))
                writer.writerow(row_out)
                yield buf.getvalue()
                buf.seek(0)
                buf.truncate()

    return StreamingResponse(
        generate(),
        media_type='text/csv',
        headers={'Content-Disposition': 'attachment; filename="dispensaries.csv"'},
    )


def _stringify(v) -> str:
    if v is None:
        return ''
    if isinstance(v, list):
        return ';'.join(str(x) for x in v)
    if isinstance(v, str):
        # Stored as JSON text — try to unwrap
        import json as _json
        try:
            parsed = _json.loads(v)
            if isinstance(parsed, list):
                return ';'.join(str(x) for x in parsed)
        except Exception as exc:
            # ECC silent-failure M-7: bad JSON falls through to the raw
            # string below which can break downstream CSV parsers. Log so
            # the data team can find the bad row.
            log.warning(
                'dispensary_csv_json_invalid err=%s sample=%r',
                str(exc)[:120], v[:80],
            )
        return v
    return str(v)


async def _build_geojson_payload(
    pool,
    state: list[str],
    license_type: list[str],
) -> tuple[bytes, bytes]:
    """Run the full geojson query and serialize. Returns ``(raw, gzipped)``.

    Pulled out of the endpoint so the procrastinate ``warm_geojson_cache``
    task (api.services.queue.tasks) can prime the cache nightly without
    duplicating the SQL or property-shape contract.
    """
    wb = WhereBuilder()
    wb.add('d.latitude IS NOT NULL')
    wb.add('d.longitude IS NOT NULL')
    wb.add("d.type IS DISTINCT FROM 'delivery'")
    if state:
        wb.add('d.state = ANY({})', state)
    if license_type:
        wb.add('d.license_type = ANY({})', license_type)

    where, args = wb.build()
    # Phase 3.2 review H-2: fail-safe LIMIT on the unauthenticated bulk
    # endpoint. Stable ORDER BY makes the cap deterministic.
    sql = f'''
        SELECT d.id, d.name, d.state, d.city, d.license_type, d.type,
               d.latitude, d.longitude
        FROM dispensaries d
        {where}
        ORDER BY d.state, d.city, d.id
        LIMIT {_BULK_ROW_CAP}
    '''

    async with pool.acquire() as conn:
        rows = await conn.fetch(sql, *args)

    features = [
        {
            'type': 'Feature',
            'geometry': {
                'type': 'Point',
                # RFC 7946 §3.1.1: [longitude, latitude] — NOT [lat, lon]
                'coordinates': [float(r['longitude']), float(r['latitude'])],
            },
            'properties': {
                'id': r['id'],
                'name': r['name'],
                'state': r.get('state'),
                'city': r.get('city'),
                'license_type': r.get('license_type'),
                'type': r.get('type'),
            },
        }
        for r in rows
    ]

    body = {'type': 'FeatureCollection', 'features': features}
    raw = json.dumps(body, separators=(',', ':')).encode('utf-8')
    # Compress in a worker thread — gzipping ~1-2 MB blocks the event
    # loop for tens of ms otherwise.
    gzipped = await asyncio.to_thread(gzip.compress, raw, 6)
    return raw, gzipped


@router.get('/api/dispensaries/geojson')
async def dispensaries_geojson(
    request: Request,
    state: list[str] = Query(default=[]),
    license_type: list[str] = Query(default=[]),
    pool=Depends(get_pool),
) -> Response:
    """RFC 7946 FeatureCollection of dispensaries with non-null coordinates.

    Lean properties (id/name/state/city/license_type) — omits
    hours/services to keep the payload under ~2 MB.
    Cache-Control allows 1 hr edge cache + 1 hr stale-while-revalidate
    since dispensary location data changes rarely.

    Phase 36 P5.4 (api/01 H-4): process-local 1h TTL cache so cold-edge
    misses don't reissue the full scan. The unfiltered case is
    pre-warmed by the nightly procrastinate task ``warm_geojson_cache``
    (registered in api.services.queue.tasks). On miss, falls back to
    a synchronous build inside an asyncio lock so concurrent first-hit
    requests don't run the query N times.

    Multi-value: repeated params, e.g. ``?state=CA&state=CO``.
    Coordinates are emitted in RFC 7946 axis order: ``[longitude, latitude]``.

    Plan 29-13: excludes delivery-only listings (same rule as the list
    and export endpoints).
    """
    cache_key = _geojson_cache_key(state, license_type)
    now = time.monotonic()
    cached = _geojson_cache.get(cache_key)

    raw: bytes | None = None
    gzipped: bytes | None = None

    if cached is not None and (now - cached[0]) < _GEOJSON_CACHE_TTL:
        raw, gzipped = cached[1], cached[2]
    else:
        # Phase 36 D5: try R2 first, but only for the unfiltered hot path.
        # Filtered queries are rare and not worth pre-warming. Wrap the
        # whole R2 attempt in a fail-open guard so any client/network/
        # auth glitch falls back to the in-process build path.
        is_unfiltered = not state and not license_type
        if is_unfiltered and _geojson_r2_enabled():
            try:
                from api.services.r2 import client as r2_client

                r2_bytes = await r2_client.get_object(GEOJSON_R2_KEY)
                if r2_bytes is not None:
                    gzipped = r2_bytes
                    # Decompress so we can also serve raw to clients that
                    # don't accept gzip. Cheap (~10ms for 2MB) and saves a
                    # second R2 round trip.
                    raw = await asyncio.to_thread(gzip.decompress, gzipped)
                    _geojson_cache[cache_key] = (
                        time.monotonic(), raw, gzipped,
                    )
            except Exception as exc:
                log.warning('geojson R2 read failed, falling back: %s', exc)

        if raw is None or gzipped is None:
            # Single-flight: hold the lock so concurrent first-hits coalesce.
            async with _geojson_cache_lock:
                cached = _geojson_cache.get(cache_key)
                if (
                    cached is not None
                    and (now - cached[0]) < _GEOJSON_CACHE_TTL
                ):
                    raw, gzipped = cached[1], cached[2]
                else:
                    raw, gzipped = await _build_geojson_payload(
                        pool, state, license_type,
                    )
                    _geojson_cache[cache_key] = (
                        time.monotonic(), raw, gzipped,
                    )

    accept_encoding = request.headers.get('accept-encoding', '')
    accepts_gzip = 'gzip' in accept_encoding.lower()
    headers = {
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=3600',
        'Vary': 'Accept-Encoding',
    }
    if accepts_gzip:
        headers['Content-Encoding'] = 'gzip'
        return Response(content=gzipped, media_type='application/json', headers=headers)
    return Response(content=raw, media_type='application/json', headers=headers)
