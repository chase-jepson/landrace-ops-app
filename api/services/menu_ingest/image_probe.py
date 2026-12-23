"""Image-quality probe for product images.

Two passes per URL:
  1. HEAD (issue #133): is the URL reachable? Anything 4xx/5xx /
     timeout is "broken" and the operator gets dinged in polish_hygiene.
  2. Range GET (issue #134): for non-broken URLs, fetch the first
     ~32KB and parse the format header (PNG IHDR / JPEG SOF / WebP
     VP8 chunks) to recover the image dimensions. Anything under
     400px on the short side counts as low-resolution.

The polish_hygiene scorer already flags missing image URLs and known
placeholder tokens (no_image, etc); this module
fills in the bottom two legs (broken + low-res).

Public entry point: ``probe_menu(menu, db_pool) -> dict[str, ProbeResult]``.

Design (locked in the issue spec):
  * Sidecar dict keyed by raw URL, NOT a NormalizedProduct field.
    NormalizedProduct stays frozen; the scorer takes the dict as an
    optional kwarg so the regression-safe fallback (``image_probe=None``
    behaves like today) is one branch in polish_hygiene.score.
  * Postgres cache (`image_probe_cache`), 24h TTL. URLs are hashed with
    sha256 for the cache key to keep the row size bounded; the in-memory
    sidecar uses raw URLs because the scorer compares against
    NormalizedProduct.image_url, which is also raw.
  * Concurrency cap: asyncio.Semaphore(10). Per-request timeout: 3.0s.
    A 500-SKU menu probes ~500 URLs at fan-out 10 ~= 50 batches × 3s
    worst-case = 150s, but most respond <500ms so real wall-clock is
    well under the acceptance budget for #134.
  * Broken == any non-2xx status code OR connection error / timeout.
    3xx redirects are followed (`follow_redirects=True`) — the FINAL
    status is what counts.
  * Low-res GET only fires AFTER a successful HEAD. No point spending
    a second round-trip + 32KB on an image the operator already gets
    dinged for being broken.
  * url_guard refuses a private address or a site whose robots.txt says no.
    Such a URL is left out of the result, so it does not count as broken.
"""
from __future__ import annotations

import asyncio
import hashlib
import logging
from dataclasses import dataclass
from typing import Iterable

import httpx
from asyncpg import Pool

from api.services.scoring.types import NormalizedMenu
from api.services.menu_ingest.image_dimensions import (
    ParseError,
    is_low_res,
    parse_dimensions,
)
from api.services.menu_ingest.url_guard import BlockedUrl, UrlGuard

logger = logging.getLogger(__name__)


# ---- Configuration constants (referenced by tests) -------------------------

PROBE_CONCURRENCY = 10
PROBE_TIMEOUT_SECONDS = 3.0
CACHE_TTL_HOURS = 24
# Issue #134: 32KB covers every PNG/JPEG/WebP header we care about.
# PNG IHDR sits in the first 24 bytes; WebP VP8 chunks by byte 30;
# JPEG SOF markers usually land within ~1KB but can be deeper when
# there's an EXIF blob. 32KB is the upper bound we've measured on
# real menu imagery. If the server ignores Range and
# ships the full image, BODY_BYTE_CEILING below stops us from
# buffering more than we need either way.
DIMENSIONS_RANGE_BYTES = 32 * 1024
BODY_BYTE_CEILING = 64 * 1024


@dataclass(frozen=True)
class ProbeResult:
    """A single probe outcome for one image URL.

    `status_code` is the FINAL HTTP status after redirects, or None when
    the request never produced a response (connection error / timeout).
    `broken` is the canonical "should this count against the operator"
    boolean — True for non-2xx + None status_code.

    Issue #134 fields:
      `width` / `height`: parsed image dimensions in px. None when the
        URL was broken (no body fetched), the GET failed, or the
        partial buffer didn't parse to a known format header.
      `low_res`: convenience flag — True when min(width, height) < 400.
        None when dimensions are unknown so polish_hygiene can tell the
        difference between "we measured and it's fine" and "we never got
        a parse." Counted against the operator only when True.
    """
    status_code: int | None
    broken: bool
    width: int | None = None
    height: int | None = None
    low_res: bool | None = None


def _url_hash(url: str) -> str:
    """sha256 hex digest of the raw URL — the persisted cache key."""
    return hashlib.sha256(url.encode('utf-8')).hexdigest()


def _collect_unique_urls(menu: NormalizedMenu) -> list[str]:
    """Dedupe non-empty image URLs preserving first-seen order.

    NormalizedProduct.image_url may be None / '' (operator hasn't uploaded
    an image, or the menu omitted the field). Those are scored by the
    `image_missing` branch in polish_hygiene — no need to probe.
    """
    seen: dict[str, None] = {}
    for product in menu.products:
        url = product.image_url
        if not url:
            continue
        if url in seen:
            continue
        seen[url] = None
    return list(seen.keys())


async def _load_cache(
    pool: Pool, urls: Iterable[str],
) -> dict[str, ProbeResult]:
    """Return cached ProbeResult per URL where probed_at is within TTL.

    URLs not in the result dict are cache misses (or stale) and need a
    fresh probe. We hash on the way in and unhash via a parallel mapping
    so the returned dict stays keyed by raw URL.
    """
    url_to_hash = {url: _url_hash(url) for url in urls}
    if not url_to_hash:
        return {}
    hashes = list(url_to_hash.values())
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            '''
            SELECT url_hash, status_code, width, height, low_res
            FROM image_probe_cache
            WHERE url_hash = ANY($1::text[])
              AND probed_at > now() - ($2 || ' hours')::interval
            ''',
            hashes, str(CACHE_TTL_HOURS),
        )
    by_hash: dict[str, dict] = {}
    for row in rows:
        h = _row_get(row, 'url_hash')
        by_hash[h] = {
            'status_code': _row_get(row, 'status_code'),
            'width': _row_get(row, 'width'),
            'height': _row_get(row, 'height'),
            'low_res': _row_get(row, 'low_res'),
        }
    out: dict[str, ProbeResult] = {}
    for url, h in url_to_hash.items():
        if h in by_hash:
            cached = by_hash[h]
            sc = cached['status_code']
            out[url] = ProbeResult(
                status_code=sc,
                broken=_is_broken(sc),
                width=cached['width'],
                height=cached['height'],
                low_res=cached['low_res'],
            )
    return out


def _row_get(row, key: str):
    """Dual-shape row access — FakeConn returns dicts, asyncpg returns Records."""
    if hasattr(row, 'get'):
        return row.get(key)
    try:
        return row[key]
    except (KeyError, IndexError):
        return None


def _is_broken(status_code: int | None) -> bool:
    """Broken == None (network error/timeout) OR non-2xx response."""
    if status_code is None:
        return True
    return not (200 <= status_code < 300)


async def _probe_one(
    client: httpx.AsyncClient,
    semaphore: asyncio.Semaphore,
    url: str,
) -> ProbeResult | None:
    """HEAD probe + (if reachable) dimensions GET under the semaphore.

    Returns ProbeResult(status_code=None, broken=True) on timeout /
    connection error, and None when url_guard refuses the URL. Any other exception is also treated as broken so
    a single weird upstream doesn't crash the whole probe pass.

    Issue #134: when HEAD succeeds (2xx), follow with a single Range GET
    for the first 32KB and parse PNG/JPEG/WebP dimensions. Both errors
    (network failure on the GET, format we don't recognize) downgrade
    to width=height=low_res=None so the operator isn't penalized for
    parser limits.
    """
    async with semaphore:
        try:
            response = await client.head(url, follow_redirects=True)
        except BlockedUrl as exc:
            logger.info('image_probe_blocked url=%r reason=%s', url[:200], exc)
            return None
        except (httpx.TimeoutException, httpx.RequestError) as exc:
            logger.debug('image_probe_network_error url=%r err=%s', url[:200], exc)
            return ProbeResult(status_code=None, broken=True)
        except Exception as exc:  # pragma: no cover - defensive
            logger.warning(
                'image_probe_unexpected_error url=%r err=%s',
                url[:200], exc,
            )
            return ProbeResult(status_code=None, broken=True)

        sc = int(response.status_code)
        broken = _is_broken(sc)
        if broken:
            return ProbeResult(status_code=sc, broken=True)

        # HEAD said 2xx — issue the dimensions GET inside the same
        # semaphore slot. Keeps the overall concurrency budget the
        # operator already signed up for at PROBE_CONCURRENCY=10.
        dims = await _fetch_dimensions(client, url)
    if dims is None:
        return ProbeResult(status_code=sc, broken=False)
    return ProbeResult(
        status_code=sc,
        broken=False,
        width=dims.width,
        height=dims.height,
        low_res=is_low_res(dims),
    )


async def _fetch_dimensions(
    client: httpx.AsyncClient,
    url: str,
):
    """Range-GET the first ~32KB and parse dimensions. None on any failure.

    Most CDNs honor `Range: bytes=0-N` and return 206 with exactly the
    requested slice. The ones that don't ship the full body; we cap
    accumulation at BODY_BYTE_CEILING so a single 5MB image doesn't
    blow up the probe pass. Any network error, non-2xx status, or
    parse failure returns None — the operator gets the benefit of the
    doubt rather than a false low-res ding.
    """
    try:
        headers = {'Range': f'bytes=0-{DIMENSIONS_RANGE_BYTES - 1}'}
        async with client.stream(
            'GET', url, headers=headers, follow_redirects=True,
        ) as response:
            sc = int(response.status_code)
            if not (200 <= sc < 300):
                return None
            buf = bytearray()
            async for chunk in response.aiter_bytes():
                buf.extend(chunk)
                if len(buf) >= BODY_BYTE_CEILING:
                    break
    except (httpx.TimeoutException, httpx.RequestError) as exc:
        logger.debug('image_dimensions_network_error url=%r err=%s', url[:200], exc)
        return None
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning(
            'image_dimensions_unexpected_error url=%r err=%s',
            url[:200], exc,
        )
        return None
    try:
        return parse_dimensions(bytes(buf))
    except ParseError as exc:
        logger.debug('image_dimensions_parse_error url=%r err=%s', url[:200], exc)
        return None


async def _persist_results(
    pool: Pool, fresh: dict[str, ProbeResult],
) -> None:
    """Upsert each fresh probe into image_probe_cache.

    On conflict (same url_hash) we overwrite — the most recent probe
    wins, and probed_at advances so the next 24h window starts now.
    """
    if not fresh:
        return
    rows = [
        (
            _url_hash(url),
            result.status_code,
            None,  # content_type — reserved column, unused today
            result.width,
            result.height,
            result.low_res,
        )
        for url, result in fresh.items()
    ]
    async with pool.acquire() as conn:
        await conn.executemany(
            '''
            INSERT INTO image_probe_cache
              (url_hash, status_code, content_type, width, height, low_res, probed_at)
            VALUES ($1, $2, $3, $4, $5, $6, now())
            ON CONFLICT (url_hash) DO UPDATE
              SET status_code = EXCLUDED.status_code,
                  content_type = EXCLUDED.content_type,
                  width = EXCLUDED.width,
                  height = EXCLUDED.height,
                  low_res = EXCLUDED.low_res,
                  probed_at = now()
            ''',
            rows,
        )


async def probe_menu(
    menu: NormalizedMenu,
    db_pool: Pool,
    *,
    client: httpx.AsyncClient | None = None,
) -> dict[str, ProbeResult]:
    """HEAD-probe every unique image URL in `menu`, returning a sidecar dict.

    Workflow:
      1. Dedupe URLs (skip None / empty).
      2. Cache lookup — return any URL probed within the 24h TTL.
      3. Fan out HEAD requests to remaining URLs at concurrency 10.
      4. Persist fresh results back to image_probe_cache.
      5. Return merged dict (cache-hits + fresh).

    `client` is an injectable hook for tests. Production passes None and
    we use a UrlGuard client with a 3s timeout.
    """
    urls = _collect_unique_urls(menu)
    if not urls:
        return {}

    cached = await _load_cache(db_pool, urls)
    to_probe = [u for u in urls if u not in cached]
    if not to_probe:
        return cached

    semaphore = asyncio.Semaphore(PROBE_CONCURRENCY)
    owns_client = client is None
    if owns_client:
        client = UrlGuard().client(timeout=PROBE_TIMEOUT_SECONDS)
    try:
        results = await asyncio.gather(
            *(_probe_one(client, semaphore, url) for url in to_probe),
            return_exceptions=False,
        )
    finally:
        if owns_client:
            await client.aclose()

    fresh = {url: r for url, r in zip(to_probe, results) if r is not None}
    try:
        await _persist_results(db_pool, fresh)
    except Exception as exc:  # pragma: no cover - defensive
        # Cache write failures must not break the run — the in-memory
        # sidecar is still good for this scoring pass.
        logger.warning('image_probe_cache_write_failed err=%s', exc)

    merged = {**cached, **fresh}
    return merged
