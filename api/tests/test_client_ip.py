"""A caller must not choose their own rate-limit address."""
from __future__ import annotations

import pytest
from fastapi import Request

from api.client_ip import client_ip
from api.db import _assert_security_env


def _request(headers: dict[str, str]) -> Request:
    return Request({
        'type': 'http', 'client': ('203.0.113.9', 1234),
        'headers': [(k.encode(), v.encode()) for k, v in headers.items()],
    })


def test_proxy_headers_are_ignored_by_default(monkeypatch):
    monkeypatch.delenv('TRUSTED_IP_HEADER', raising=False)
    request = _request({'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '1.2.3.4'})
    assert client_ip(request) == '203.0.113.9'


def test_the_named_header_is_used(monkeypatch):
    monkeypatch.setenv('TRUSTED_IP_HEADER', 'cf-connecting-ip')
    assert client_ip(_request({'cf-connecting-ip': ' 1.2.3.4 '})) == '1.2.3.4'
    assert client_ip(_request({})) == '203.0.113.9'


@pytest.mark.parametrize('header', ['x-forwarded-for', ' X-Forwarded-For ', 'Forwarded'])
def test_startup_refuses_a_header_that_callers_can_extend(monkeypatch, header):
    monkeypatch.setenv('TRUSTED_IP_HEADER', header)
    with pytest.raises(RuntimeError, match='TRUSTED_IP_HEADER'):
        _assert_security_env()


@pytest.mark.parametrize('header', ['', 'cf-connecting-ip'])
def test_startup_accepts_no_header_or_one_that_the_proxy_sets(monkeypatch, header):
    monkeypatch.setenv('TRUSTED_IP_HEADER', header)
    _assert_security_env()
