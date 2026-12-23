"""Image URLs from a menu file: public hosts only, and only if robots.txt agrees."""
from __future__ import annotations

import socket

import httpx
import pytest
import respx

from api.services.menu_ingest import url_guard
from api.services.menu_ingest.image_probe import probe_menu
from api.services.menu_ingest.url_guard import BlockedUrl, UrlGuard
from api.tests.test_menu_ingest.test_image_probe import _FakeConn, _FakePool, _mk_menu

IMAGE = 'https://images.example.com/a.jpg'
ROBOTS = 'https://images.example.com/robots.txt'
PUBLIC_IP = '93.184.215.14'


@pytest.fixture(autouse=True)
def addresses(monkeypatch):
    """Fake DNS: every host is public unless a test says otherwise."""
    table: dict[str, str] = {}

    def lookup(host, port):
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, '', (table.get(host, PUBLIC_IP), 0))]

    monkeypatch.setattr(url_guard.socket, 'getaddrinfo', lookup)
    return table


async def _head(url: str = IMAGE) -> httpx.Response:
    async with UrlGuard().client(timeout=1) as client:
        return await client.head(url, follow_redirects=True)


@respx.mock
@pytest.mark.parametrize(('status', 'body', 'allowed'), [
    (200, 'User-agent: *\nDisallow:\n', True),
    (200, 'User-agent: *\nDisallow: /admin\n', True),
    (200, 'User-agent: *\nDisallow: /\n', False),
    (200, 'User-agent: LandraceOpsImageCheck\nDisallow: /\n', False),
    (404, '', True),
    (401, '', False),
    (403, '', False),
    (503, '', False),
])
async def test_robots_answer_decides(status, body, allowed):
    respx.get(ROBOTS).respond(status, text=body)
    image = respx.head(IMAGE).respond(200)
    if allowed:
        assert (await _head()).status_code == 200
    else:
        with pytest.raises(BlockedUrl, match='does not allow'):
            await _head()
    assert image.called is allowed


@respx.mock
async def test_unreachable_robots_blocks_the_read():
    respx.get(ROBOTS).mock(side_effect=httpx.ConnectTimeout)
    with pytest.raises(BlockedUrl):
        await _head()


@respx.mock
@pytest.mark.parametrize('address', [
    '127.0.0.1', '10.0.0.5', '192.168.1.1', '169.254.169.254', '::ffff:10.0.0.1', '::1',
])
async def test_private_address_gets_no_request(addresses, address):
    addresses['images.example.com'] = address
    with pytest.raises(BlockedUrl, match='not a public address'):
        await _head()
    assert not respx.calls


@respx.mock
async def test_redirect_to_a_private_address_is_refused(addresses):
    addresses['inside.example.com'] = '10.0.0.5'
    respx.get(ROBOTS).respond(404)
    respx.head(IMAGE).respond(302, headers={'Location': 'http://inside.example.com/x'})
    with pytest.raises(BlockedUrl, match='inside.example.com'):
        await _head()


@respx.mock
async def test_probe_leaves_out_refused_images_and_reads_robots_once():
    robots = respx.get(ROBOTS).respond(200, text='User-agent: *\nDisallow: /private/\n')
    respx.head(IMAGE).respond(404)
    menu = _mk_menu([IMAGE, 'https://images.example.com/private/b.jpg'])
    result = await probe_menu(menu, _FakePool(_FakeConn()))
    assert {url: r.broken for url, r in result.items()} == {IMAGE: True}
    assert robots.call_count == 1
