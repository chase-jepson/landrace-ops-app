"""Rules for a request to an image URL that came from a menu file.

Two checks run before each request, and again for each redirect:

- The host must be on the public internet. A menu file must not make the
  server call its own network.
- The site's robots.txt must allow the read. A site without one has no rules.
  If the check fails, the image is not read.
"""
from __future__ import annotations

import asyncio
import ipaddress
import socket
from urllib.robotparser import RobotFileParser

import httpx

USER_AGENT = 'LandraceOpsImageCheck'
DNS_TIMEOUT_SECONDS = 2.0
_ROBOTS_FETCH = 'robots_fetch'


class BlockedUrl(Exception):
    """The URL must not be read. The message says why."""


async def _assert_public_host(host: str) -> None:
    try:
        found = await asyncio.wait_for(
            asyncio.to_thread(socket.getaddrinfo, host, None), DNS_TIMEOUT_SECONDS,
        )
    except (OSError, UnicodeError, asyncio.TimeoutError) as exc:
        raise BlockedUrl(f'cannot look up {host}') from exc
    for info in found:
        address = ipaddress.ip_address(info[4][0])
        if not address.is_global or address.is_multicast:
            raise BlockedUrl(f'{host} is not a public address')


def _rules(status_code: int, text: str) -> RobotFileParser:
    rules = RobotFileParser()
    if 200 <= status_code < 300:
        rules.parse(text.splitlines())
    elif 400 <= status_code < 500 and status_code not in (401, 403):
        rules.parse([])  # no robots.txt, so no rules
    else:
        rules.disallow_all = True
    return rules


class UrlGuard:
    """An httpx request hook. It reads each site's robots.txt once."""

    def __init__(self) -> None:
        self._rules_by_site: dict[str, asyncio.Task[RobotFileParser]] = {}

    def client(self, timeout: float) -> httpx.AsyncClient:
        self._client = httpx.AsyncClient(
            timeout=timeout,
            headers={'User-Agent': USER_AGENT},
            event_hooks={'request': [self.check]},
        )
        return self._client

    async def check(self, request: httpx.Request) -> None:
        await _assert_public_host(request.url.host)
        if request.extensions.get(_ROBOTS_FETCH):
            return
        site = str(request.url.copy_with(raw_path=b'/robots.txt', fragment=None))
        if site not in self._rules_by_site:
            self._rules_by_site[site] = asyncio.create_task(self._read_rules(site))
        rules = await self._rules_by_site[site]
        if not rules.can_fetch(USER_AGENT, str(request.url)):
            raise BlockedUrl(f'{site} does not allow this read')

    async def _read_rules(self, robots_url: str) -> RobotFileParser:
        try:
            response = await self._client.get(
                robots_url, follow_redirects=True, extensions={_ROBOTS_FETCH: True},
            )
        except (httpx.HTTPError, httpx.InvalidURL, BlockedUrl):
            return _rules(503, '')
        return _rules(response.status_code, response.text)
