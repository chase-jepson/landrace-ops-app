"""The deploy files must not let a caller choose their own rate-limit address.

The rate limits use the address that uvicorn reports. So these tests read the
real start commands and run uvicorn's own proxy code with their settings.
"""
from __future__ import annotations

import json
import shlex
import tomllib
from pathlib import Path

import pytest
import uvicorn
from uvicorn.main import main as uvicorn_cli
from uvicorn.middleware.proxy_headers import ProxyHeadersMiddleware

API = Path(__file__).resolve().parents[1]
PROXY = '10.0.0.7'
VISITOR = '203.0.113.9'
INVENTED = '6.6.6.6'


def _docker_command() -> list[str]:
    lines = (API / 'Dockerfile').read_text().splitlines()
    [command] = [line.removeprefix('CMD ') for line in lines if line.startswith('CMD ')]
    return json.loads(command)


def _railway_command() -> list[str]:
    deploy = tomllib.loads((API / 'railway.toml').read_text())['deploy']
    shell, flag, script = shlex.split(deploy['startCommand'])
    assert (shell, flag) == ('sh', '-c')
    return shlex.split(script.replace('${PORT:-8080}', '8080'))


async def _address_seen_by_the_api(command: list[str]) -> str:
    """The caller's address for a request through the proxy. The caller wrote
    INVENTED into the header, and the proxy added the caller's real address."""
    assert command[0] == 'uvicorn'
    options = uvicorn_cli.make_context('uvicorn', command[1:]).params
    assert options['proxy_headers']
    config = uvicorn.Config('api.main:app', forwarded_allow_ips=options['forwarded_allow_ips'])
    seen: list[str] = []

    async def app(scope, receive, send) -> None:
        seen.append(scope['client'][0])

    scope = {
        'type': 'http', 'scheme': 'http', 'client': (PROXY, 1234),
        'headers': [(b'x-forwarded-for', f'{INVENTED}, {VISITOR}'.encode())],
    }
    await ProxyHeadersMiddleware(app, trusted_hosts=config.forwarded_allow_ips)(scope, None, None)
    return seen[0]


@pytest.mark.parametrize('command', [_docker_command, _railway_command])
async def test_no_forwarded_address_is_trusted_by_default(monkeypatch, command):
    monkeypatch.delenv('FORWARDED_ALLOW_IPS', raising=False)
    assert await _address_seen_by_the_api(command()) == PROXY


@pytest.mark.parametrize('command', [_docker_command, _railway_command])
async def test_the_named_proxy_gives_the_real_visitor(monkeypatch, command):
    monkeypatch.setenv('FORWARDED_ALLOW_IPS', PROXY)
    assert await _address_seen_by_the_api(command()) == VISITOR
