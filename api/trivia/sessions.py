"""Anonymous player session tokens for Landrace Trivia.

A token is generated when a player joins a room without being signed in to
Landrace Ops. The token is stored in their browser localStorage and is
persisted on the trivia_players row at join time. Reconnects send the same
token to re-bind to the same player row.

The token is opaque, URL-safe, and unsigned - it is not a JWT. Authorization
is done by matching the token against trivia_players.anon_session_token for
the requested room.
"""
from __future__ import annotations

import re
import secrets

_TOKEN_PATTERN = re.compile(r'^[A-Za-z0-9_-]{32,64}$')


def generate_anon_session_token() -> str:
    return secrets.token_urlsafe(36)


def is_valid_token(token: str) -> bool:
    if not isinstance(token, str):
        return False
    return bool(_TOKEN_PATTERN.match(token))
