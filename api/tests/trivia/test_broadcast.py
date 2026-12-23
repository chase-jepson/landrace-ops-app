from __future__ import annotations

import pytest

from api.trivia.broadcast import broadcast_room_event


@pytest.mark.asyncio
async def test_broadcast_sends_to_room_channel(monkeypatch):
    captured: dict = {}

    async def fake_send(channel: str, event: str, payload: dict):
        captured.update({'channel': channel, 'event': event, 'payload': payload})

    monkeypatch.setattr('api.trivia.broadcast._send_realtime_broadcast', fake_send)

    await broadcast_room_event(
        code='LAND-A2XQ7K',
        event_type='teams_updated',
        payload={'type': 'teams_updated', 'teams': []},
    )

    assert captured['channel'] == 'trivia:room:LAND-A2XQ7K'
    assert captured['event'] == 'teams_updated'
    assert captured['payload']['type'] == 'teams_updated'
