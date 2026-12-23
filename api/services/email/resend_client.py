"""Resend transactional email client (Phase 32-09, D-18, COMP-07).

Thin async httpx wrapper around ``POST https://api.resend.com/emails``.

Contract:
  - ``ResendClient.send(...)`` returns the Resend message id on success.
  - Raises ``EmailSendError`` on 4xx/5xx/network failure, carrying the
    Resend ``message`` field so callers can log the specific cause.
  - Retries once on HTTP 429 with a 1s backoff (Pitfall 8 analog — same
    discipline as Supabase Auth rate-limit handling).

Env-driven defaults:
  - ``RESEND_API_KEY`` — Authorization: Bearer <key>
  - ``RESEND_FROM_EMAIL`` — default ``from`` address when caller omits it

Both are read at runtime (inside ``__init__`` of a new instance), NOT at
module import. This matters because the test suite and CI don't set these
env vars — unit tests mock ``httpx.AsyncClient.post`` so no real Resend
calls ever happen in CI.
"""
from __future__ import annotations

import asyncio
import os

import httpx


RESEND_URL = 'https://api.resend.com/emails'


class EmailSendError(Exception):
    """Raised when a Resend send fails (4xx/5xx/network/rate-limit)."""


class ResendClient:
    """Async context-managed client for the Resend Emails API."""

    def __init__(
        self,
        api_key: str | None = None,
        *,
        client: httpx.AsyncClient | None = None,
        default_from: str | None = None,
    ) -> None:
        self._api_key = api_key or os.environ.get('RESEND_API_KEY', '')
        self._default_from = default_from or os.environ.get('RESEND_FROM_EMAIL', '')
        self._client = client
        self._owns_client = client is None

    async def __aenter__(self) -> 'ResendClient':
        if self._owns_client:
            self._client = httpx.AsyncClient(timeout=15.0)
        return self

    async def __aexit__(self, *_exc: object) -> None:
        if self._owns_client and self._client is not None:
            await self._client.aclose()

    async def send(
        self,
        *,
        to: list[str],
        subject: str,
        html: str,
        text: str,
        from_email: str | None = None,
        reply_to: str | None = None,
    ) -> str:
        """POST the email to Resend. Returns the message id on success.

        Retries once on 429 with a 1s backoff. Raises ``EmailSendError`` on
        any other 4xx/5xx, on a second 429, or on transport failure.
        """
        assert self._client is not None, 'ResendClient used outside async with'

        body: dict = {
            'from': from_email or self._default_from,
            'to': to,
            'subject': subject,
            'html': html,
            'text': text,
        }
        if reply_to:
            body['reply_to'] = reply_to
        headers = {
            'Authorization': f'Bearer {self._api_key}',
            'Content-Type': 'application/json',
        }

        for attempt in (0, 1):  # one retry on 429
            try:
                resp = await self._client.post(RESEND_URL, json=body, headers=headers)
            except httpx.HTTPError as e:
                raise EmailSendError(f'resend_network: {e}') from e

            if resp.status_code == 429 and attempt == 0:
                # Back off once then retry. asyncio.sleep is the patch point
                # tests use to avoid real wall time.
                await asyncio.sleep(1.0)
                continue

            if resp.status_code >= 400:
                try:
                    err = resp.json().get('message', 'unknown_error')
                except ValueError:
                    err = resp.text or 'unknown_error'
                if resp.status_code == 429:
                    raise EmailSendError(f'rate_limit: {err}')
                raise EmailSendError(err)

            try:
                payload = resp.json()
            except ValueError as e:
                raise EmailSendError(f'resend_bad_response: {e}') from e
            msg_id = payload.get('id', '') if isinstance(payload, dict) else ''
            if not msg_id:
                raise EmailSendError('resend_no_id')
            return msg_id

        # Both attempts exhausted on 429.
        raise EmailSendError('rate_limit: retries_exhausted')
