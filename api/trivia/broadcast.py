"""Server-authoritative broadcaster for Landrace Trivia.

Posts to Supabase Realtime broadcast channels using the postgres
realtime.send() function via asyncpg. With private:=true the message
routes through realtime.messages and the SELECT policy on that table
determines which subscribers receive it.

Channel naming: each room has its own topic: trivia:room:<CODE>

The FastAPI service is the only writer; clients subscribe in
web-next/lib/trivia/realtime.ts.

Reference for the pattern:
supabase/migrations/20260426010000_admin_realtime_triggers.sql
"""
from __future__ import annotations

import json
from typing import Any

from api.db import get_pool


async def _send_realtime_broadcast(channel: str, event: str, payload: dict[str, Any]) -> None:
    pool = get_pool()
    async with pool.acquire() as conn:
        # realtime.send(payload jsonb, event text, topic text, private boolean)
        # default=str so datetimes serialize as ISO strings rather than
        # raising TypeError. Trivia payloads commonly carry expires_at and
        # other timestamps; the client decodes them as strings either way.
        await conn.execute(
            "select realtime.send($1::jsonb, $2, $3, true)",
            json.dumps(payload, default=str),
            event,
            channel,
        )


async def broadcast_room_event(code: str, event_type: str, payload: dict[str, Any]) -> None:
    channel = f'trivia:room:{code}'
    await _send_realtime_broadcast(channel, event_type, payload)
