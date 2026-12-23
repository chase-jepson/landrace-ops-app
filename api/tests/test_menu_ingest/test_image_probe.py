"""Issue #133: tests for the HEAD-probe image checker.

Covers:
  * URL dedupe (same URL on two products → one HEAD).
  * None / empty image_url short-circuits with no DB or network calls.
  * Concurrency cap of PROBE_CONCURRENCY (semaphore wired correctly).
  * Cache hit: a URL already in image_probe_cache is NOT re-probed.
  * 200 / 404 / 5xx / timeout map to the right ProbeResult shape.
  * Cache write happens for every fresh probe.

The transport is mocked via ``httpx.MockTransport`` so tests run offline.
The DB pool is the lightweight FakeImageProbePool below — modelled on the
shape used by api/services/menu_ingest/image_probe._load_cache and
_persist_results, not the global FakePool from conftest (which only
exposes one connection and bakes in route-test SQL conventions).
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any
from unittest.mock import AsyncMock

import httpx
import pytest

from api.services.scoring.types import NormalizedMenu, NormalizedProduct
from api.services.menu_ingest import image_probe as ip_module
from api.services.menu_ingest.image_probe import (
    PROBE_CONCURRENCY,
    PROBE_TIMEOUT_SECONDS,
    ProbeResult,
    probe_menu,
)


# ---------------------------------------------------------------------------
# Fakes
# ---------------------------------------------------------------------------


class _FakeConn:
    """Records every SQL it sees so the test can assert on shape.

    `cache_rows` is the canned response for the SELECT in _load_cache.
    `executemany_calls` accumulates each INSERT batch from _persist_results.
    """

    def __init__(self, cache_rows: list[dict[str, Any]] | None = None) -> None:
        self.cache_rows = list(cache_rows or [])
        self.fetch_calls: list[tuple[str, tuple]] = []
        self.executemany_calls: list[tuple[str, list]] = []

    async def fetch(self, sql: str, *args: Any) -> list[dict[str, Any]]:
        self.fetch_calls.append((sql, args))
        return list(self.cache_rows)

    async def executemany(self, sql: str, rows: list) -> None:
        self.executemany_calls.append((sql, list(rows)))


class _FakePool:
    """asyncpg.Pool stand-in scoped to image_probe's needs only."""

    def __init__(self, conn: _FakeConn) -> None:
        self.conn = conn

    def acquire(self):
        conn = self.conn

        class _Ctx:
            async def __aenter__(self_inner):
                return conn

            async def __aexit__(self_inner, exc_type, exc, tb):
                return False

        return _Ctx()


def _mk_menu(image_urls: list[str | None]) -> NormalizedMenu:
    """Build a NormalizedMenu where each product carries one of the URLs."""
    products = tuple(
        NormalizedProduct(
            id=f'p{i}',
            name=f'Test Product {i}',
            brand='TestBrand',
            category='flower',
            size='3.5g',
            price_cents=4500,
            thc_pct=22.0,
            description='Sample.',
            image_url=url,
            in_stock=True,
        )
        for i, url in enumerate(image_urls)
    )
    return NormalizedMenu(
        dispensary_id='disp-1',
        source='csv',
        read_at=datetime(2026, 5, 6, 12, 0, tzinfo=timezone.utc),
        products=products,
    )


def _mock_client(routes: dict[str, httpx.Response | Exception]) -> httpx.AsyncClient:
    """Build an AsyncClient whose transport returns canned responses per URL.

    Pass ``Exception`` instances (e.g. httpx.TimeoutException) to simulate
    network errors — the transport will raise them.
    """
    def _handler(request: httpx.Request) -> httpx.Response:
        url = str(request.url)
        result = routes.get(url)
        if isinstance(result, Exception):
            raise result
        if result is None:
            return httpx.Response(404)
        return result

    return httpx.AsyncClient(
        transport=httpx.MockTransport(_handler),
        timeout=PROBE_TIMEOUT_SECONDS,
    )


# ---------------------------------------------------------------------------
# Tests
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_dedupes_urls_across_products():
    """Two products with the same URL HEAD-probe ONCE.

    #134: the dimensions GET fires after the HEAD when the URL is 2xx,
    so per URL we see two requests (HEAD + GET). The dedupe contract
    we care about is "each unique URL produces one HEAD" - we filter
    on method to assert that.
    """
    menu = _mk_menu([
        'https://cdn/img-a.jpg',
        'https://cdn/img-a.jpg',  # duplicate
        'https://cdn/img-b.jpg',
    ])
    pool = _FakePool(_FakeConn(cache_rows=[]))

    head_urls: list[str] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.method == 'HEAD':
            head_urls.append(str(request.url))
        return httpx.Response(200)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(menu, pool, client=client)
    finally:
        await client.aclose()

    assert sorted(head_urls) == [
        'https://cdn/img-a.jpg',
        'https://cdn/img-b.jpg',
    ]
    assert set(result.keys()) == {
        'https://cdn/img-a.jpg', 'https://cdn/img-b.jpg',
    }
    for r in result.values():
        assert r.broken is False
        assert r.status_code == 200


@pytest.mark.asyncio
async def test_none_and_empty_urls_skipped_with_no_network_or_db():
    """All products missing URLs → empty dict, no DB or network touched."""
    menu = _mk_menu([None, '', None])
    conn = _FakeConn()
    pool = _FakePool(conn)

    # Network would explode if called.
    def _explode(request: httpx.Request) -> httpx.Response:
        raise AssertionError(f'should not probe: {request.url}')

    client = httpx.AsyncClient(transport=httpx.MockTransport(_explode))
    try:
        result = await probe_menu(menu, pool, client=client)
    finally:
        await client.aclose()

    assert result == {}
    assert conn.fetch_calls == []
    assert conn.executemany_calls == []


@pytest.mark.asyncio
async def test_cache_hit_short_circuits_network_call():
    """A URL whose hash lives in image_probe_cache (within TTL) is reused."""
    url = 'https://cdn/cached.jpg'
    cached_hash = ip_module._url_hash(url)
    conn = _FakeConn(cache_rows=[{'url_hash': cached_hash, 'status_code': 200}])
    pool = _FakePool(conn)

    def _explode(request: httpx.Request) -> httpx.Response:
        raise AssertionError(f'cache hit should skip network: {request.url}')

    client = httpx.AsyncClient(transport=httpx.MockTransport(_explode))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    assert result == {url: ProbeResult(status_code=200, broken=False)}
    # Cache was read; nothing was written (no fresh probes).
    assert len(conn.fetch_calls) == 1
    assert conn.executemany_calls == []


@pytest.mark.asyncio
async def test_status_codes_map_to_broken_flag():
    """200 → broken False; 404 / 5xx → broken True."""
    urls = [
        'https://cdn/ok.jpg',
        'https://cdn/missing.jpg',
        'https://cdn/server-err.jpg',
    ]
    pool = _FakePool(_FakeConn())
    client = _mock_client({
        urls[0]: httpx.Response(200),
        urls[1]: httpx.Response(404),
        urls[2]: httpx.Response(503),
    })
    try:
        result = await probe_menu(_mk_menu(urls), pool, client=client)
    finally:
        await client.aclose()

    assert result[urls[0]] == ProbeResult(status_code=200, broken=False)
    assert result[urls[1]] == ProbeResult(status_code=404, broken=True)
    assert result[urls[2]] == ProbeResult(status_code=503, broken=True)


@pytest.mark.asyncio
async def test_timeout_recorded_as_broken_with_no_status():
    """httpx.TimeoutException → ProbeResult(status_code=None, broken=True)."""
    url = 'https://cdn/slow.jpg'
    pool = _FakePool(_FakeConn())
    client = _mock_client({
        url: httpx.TimeoutException('timed out'),
    })
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    assert result[url] == ProbeResult(status_code=None, broken=True)


@pytest.mark.asyncio
async def test_connection_error_recorded_as_broken():
    """httpx.ConnectError (subclass of RequestError) → broken True."""
    url = 'https://cdn/dead.jpg'
    pool = _FakePool(_FakeConn())
    client = _mock_client({
        url: httpx.ConnectError('refused'),
    })
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    assert result[url].broken is True
    assert result[url].status_code is None


@pytest.mark.asyncio
async def test_fresh_results_are_persisted_to_cache():
    """Every URL we actually probed gets an executemany INSERT."""
    urls = ['https://cdn/a.jpg', 'https://cdn/b.jpg']
    conn = _FakeConn(cache_rows=[])
    pool = _FakePool(conn)
    client = _mock_client({
        urls[0]: httpx.Response(200),
        urls[1]: httpx.Response(404),
    })
    try:
        await probe_menu(_mk_menu(urls), pool, client=client)
    finally:
        await client.aclose()

    assert len(conn.executemany_calls) == 1
    sql, rows = conn.executemany_calls[0]
    assert 'INSERT INTO image_probe_cache' in sql
    assert len(rows) == 2
    # Each row is (url_hash, status_code, content_type, width, height,
    # low_res). status_code at index 1 matches the response; dimensions
    # are None for these synthetic 200-with-empty-body cases.
    statuses = sorted(r[1] for r in rows)
    assert statuses == [200, 404]


@pytest.mark.asyncio
async def test_concurrency_cap_is_respected(monkeypatch):
    """In-flight HEADs are capped at PROBE_CONCURRENCY at any moment.

    We feed 30 URLs but instrument the handler to track concurrent
    in-flight calls and assert it never exceeds PROBE_CONCURRENCY (10).
    """
    n_urls = 30
    urls = [f'https://cdn/img-{i}.jpg' for i in range(n_urls)]
    pool = _FakePool(_FakeConn())

    in_flight = 0
    peak_in_flight = 0
    lock = asyncio.Lock()

    async def _async_handler(request: httpx.Request) -> httpx.Response:
        nonlocal in_flight, peak_in_flight
        async with lock:
            in_flight += 1
            peak_in_flight = max(peak_in_flight, in_flight)
        # Hold the slot briefly so multiple coroutines can stack up.
        await asyncio.sleep(0.01)
        async with lock:
            in_flight -= 1
        return httpx.Response(200)

    client = httpx.AsyncClient(
        transport=httpx.MockTransport(_async_handler),
        timeout=PROBE_TIMEOUT_SECONDS,
    )
    try:
        result = await probe_menu(_mk_menu(urls), pool, client=client)
    finally:
        await client.aclose()

    assert len(result) == n_urls
    # The semaphore guarantees we never exceed PROBE_CONCURRENCY
    # outstanding HEADs at any moment.
    assert peak_in_flight <= PROBE_CONCURRENCY
    # And we did actually exercise the cap (otherwise the test is vacuous).
    assert peak_in_flight >= 2


@pytest.mark.asyncio
async def test_cache_hit_and_miss_merge_into_one_dict():
    """Some URLs hit cache, others fan out — final dict carries both."""
    cached_url = 'https://cdn/cached.jpg'
    fresh_url = 'https://cdn/fresh.jpg'
    conn = _FakeConn(cache_rows=[{
        'url_hash': ip_module._url_hash(cached_url),
        'status_code': 200,
    }])
    pool = _FakePool(conn)
    client = _mock_client({fresh_url: httpx.Response(404)})
    try:
        result = await probe_menu(
            _mk_menu([cached_url, fresh_url]), pool, client=client,
        )
    finally:
        await client.aclose()

    assert set(result.keys()) == {cached_url, fresh_url}
    assert result[cached_url] == ProbeResult(status_code=200, broken=False)
    assert result[fresh_url] == ProbeResult(status_code=404, broken=True)
    # Only the fresh URL should appear in the persist batch.
    assert len(conn.executemany_calls) == 1
    rows = conn.executemany_calls[0][1]
    assert len(rows) == 1
    assert rows[0][1] == 404


@pytest.mark.asyncio
async def test_redirect_final_status_used():
    """3xx responses are followed; the final status is what counts."""
    url = 'https://cdn/redirect.jpg'

    def _handler(request: httpx.Request) -> httpx.Response:
        if str(request.url) == url:
            return httpx.Response(
                301, headers={'Location': 'https://cdn/final.jpg'},
            )
        # Final hop returns 200.
        return httpx.Response(200)

    pool = _FakePool(_FakeConn())
    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    # We index by the original URL (the operator's product carries it).
    assert result[url] == ProbeResult(status_code=200, broken=False)


# ---------------------------------------------------------------------------
# Issue #134: dimensions GET + low_res flagging
# ---------------------------------------------------------------------------


def _png_bytes(width: int, height: int) -> bytes:
    """Synthesize a PNG with known dimensions via Pillow.

    We don't need a binary fixture file - Pillow encodes deterministic
    PNGs with the IHDR chunk in the first 24 bytes, which is exactly
    what parse_dimensions reads.
    """
    import io as _io
    from PIL import Image as _Image
    img = _Image.new('RGB', (width, height), color=(128, 128, 128))
    buf = _io.BytesIO()
    img.save(buf, format='PNG')
    return buf.getvalue()


@pytest.mark.asyncio
async def test_low_res_thumbnail_flagged_via_dimensions_get():
    """A 100x100 PNG fetched after HEAD-200 is marked low_res=True."""
    url = 'https://cdn/thumb.jpg'
    pool = _FakePool(_FakeConn())
    body = _png_bytes(100, 100)

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.method == 'HEAD':
            return httpx.Response(200)
        # GET returns the PNG body. Range header is honored implicitly:
        # the body fits in 32KB so the request gets the whole image.
        return httpx.Response(200, content=body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.broken is False
    assert probe.width == 100
    assert probe.height == 100
    assert probe.low_res is True


@pytest.mark.asyncio
async def test_full_size_image_not_flagged_low_res():
    """A 1200x1200 PNG is not low_res."""
    url = 'https://cdn/full.jpg'
    pool = _FakePool(_FakeConn())
    body = _png_bytes(1200, 1200)

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.width == 1200
    assert probe.height == 1200
    assert probe.low_res is False


@pytest.mark.asyncio
async def test_banner_image_short_side_under_400_flagged_low_res():
    """A 600x300 banner-style image is flagged - per #134 acceptance,
    a single dimension under 400 counts."""
    url = 'https://cdn/banner.jpg'
    pool = _FakePool(_FakeConn())
    body = _png_bytes(600, 300)

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.width == 600
    assert probe.height == 300
    assert probe.low_res is True


@pytest.mark.asyncio
async def test_broken_url_skips_dimensions_get():
    """When HEAD returns 4xx, the GET pass is skipped (no body fetched)."""
    url = 'https://cdn/missing.jpg'
    pool = _FakePool(_FakeConn())

    methods_seen: list[str] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        methods_seen.append(request.method)
        return httpx.Response(404)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    # Only the HEAD should have fired - no point spending a GET on a
    # URL the operator already gets dinged for being broken.
    assert methods_seen == ['HEAD']
    probe = result[url]
    assert probe.broken is True
    assert probe.width is None
    assert probe.height is None
    assert probe.low_res is None


@pytest.mark.asyncio
async def test_unparseable_body_leaves_dimensions_unknown():
    """When the GET returns garbage that doesn't look like an image,
    we don't ding the operator - width/height/low_res stay None and
    the URL still scores as a good image (HEAD 2xx, not placeholder)."""
    url = 'https://cdn/weird.jpg'
    pool = _FakePool(_FakeConn())

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.method == 'HEAD':
            return httpx.Response(200)
        return httpx.Response(200, content=b'this is not an image')

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.broken is False
    assert probe.width is None
    assert probe.height is None
    assert probe.low_res is None


@pytest.mark.asyncio
async def test_dimensions_get_failure_does_not_break_the_probe():
    """The HEAD succeeds, but the GET errors out. Probe stays not-broken
    (HEAD told us the URL works) and dimensions stay unknown."""
    url = 'https://cdn/get-fails.jpg'
    pool = _FakePool(_FakeConn())

    def _handler(request: httpx.Request) -> httpx.Response:
        if request.method == 'HEAD':
            return httpx.Response(200)
        raise httpx.TimeoutException('GET timed out')

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.broken is False
    assert probe.status_code == 200
    assert probe.width is None
    assert probe.low_res is None


@pytest.mark.asyncio
async def test_dimensions_persisted_to_cache():
    """Fresh probes that recover dimensions write width/height/low_res
    into the executemany rows."""
    url = 'https://cdn/sized.jpg'
    conn = _FakeConn()
    pool = _FakePool(conn)
    body = _png_bytes(800, 600)

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_handler))
    try:
        await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    assert len(conn.executemany_calls) == 1
    rows = conn.executemany_calls[0][1]
    assert len(rows) == 1
    # Row layout: (url_hash, status_code, content_type, width, height, low_res).
    row = rows[0]
    assert row[1] == 200
    assert row[3] == 800   # width
    assert row[4] == 600   # height
    assert row[5] is False  # low_res


@pytest.mark.asyncio
async def test_cached_low_res_round_trips_without_network():
    """A URL already in cache with low_res=True is reused - no HEAD,
    no GET, the cached dims come back on the ProbeResult."""
    url = 'https://cdn/cached-thumb.jpg'
    conn = _FakeConn(cache_rows=[{
        'url_hash': ip_module._url_hash(url),
        'status_code': 200,
        'width': 100,
        'height': 100,
        'low_res': True,
    }])
    pool = _FakePool(conn)

    def _explode(request: httpx.Request) -> httpx.Response:
        raise AssertionError(f'cache hit should skip network: {request.url}')

    client = httpx.AsyncClient(transport=httpx.MockTransport(_explode))
    try:
        result = await probe_menu(_mk_menu([url]), pool, client=client)
    finally:
        await client.aclose()

    probe = result[url]
    assert probe.status_code == 200
    assert probe.broken is False
    assert probe.width == 100
    assert probe.height == 100
    assert probe.low_res is True
