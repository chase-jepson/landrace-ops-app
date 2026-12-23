"""The caller's IP address, for rate limits.

Any caller can send any header. So a proxy header counts only when the
installer names it in ``TRUSTED_IP_HEADER``, for example ``cf-connecting-ip``
when every request comes through Cloudflare.
"""
from __future__ import annotations

import os

from fastapi import Request


def client_ip(request: Request) -> str | None:
    header = os.environ.get('TRUSTED_IP_HEADER')
    if header:
        value = request.headers.get(header)
        if value:
            return value.strip()
    return request.client.host if request.client else None
