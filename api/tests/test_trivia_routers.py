"""Tests for api/routers/trivia.py.

Lives in api/tests/ (not api/tests/trivia/) because that subdir is for
non-router domain logic (selection helper, session token utility). Per
the project convention, router tests sit next to other test_*_routers
files in api/tests/.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from api.auth import current_user


FAKE_HOST = {
    'id': '00000000-0000-0000-0000-000000000001',
    'email': 'host@example.com',
}


@pytest.fixture
def broadcast_spy(monkeypatch):
    """Capture broadcasts without making real HTTP calls.

    Monkeypatches ``api.trivia.broadcast._send_realtime_broadcast`` so the
    public wrapper (``broadcast_room_event``) still composes the channel
    name as ``trivia:room:<CODE>`` and we record what it would send.
    """
    events: list[dict] = []

    async def spy(channel: str, event: str, payload: dict) -> None:
        events.append({'channel': channel, 'event': event, 'payload': payload})

    monkeypatch.setattr(
        'api.trivia.broadcast._send_realtime_broadcast', spy
    )

    class Spy:
        def events_for(self, code: str) -> list[dict]:
            return [e for e in events if e['channel'] == f'trivia:room:{code}']

        @property
        def all(self) -> list[dict]:
            return list(events)

    return Spy()


@pytest.fixture
def host_client(app, client, db_pool):
    """TestClient with current_user overridden to a fake host.

    Mirrors the admin_client fixture in conftest. Yields (client, db_pool)
    so tests can poke FakeConnection.fetch_rows / fetchval_value directly.

    Takes ``app`` via fixture (not module-level import) because
    test_rate_limit.py reloads ``api.main`` mid-suite, which orphans any
    module-level ``app`` reference. The ``app`` fixture in conftest
    re-imports per-test so we always grab the current FastAPI instance.
    """
    app.dependency_overrides[current_user] = lambda: FAKE_HOST
    try:
        yield client, db_pool
    finally:
        app.dependency_overrides.pop(current_user, None)


def test_create_room_requires_auth(client):
    # No override -> real current_user runs and rejects missing Authorization.
    resp = client.post(
        '/api/trivia/rooms',
        json={
            'game': 'cannabis_knowledge',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
        },
    )
    assert resp.status_code == 401


def test_create_room_rejects_unknown_game(host_client):
    client, _pool = host_client
    resp = client.post(
        '/api/trivia/rooms',
        json={
            'game': 'nonexistent_game',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
        },
    )
    assert resp.status_code == 422


def test_create_room_returns_code_and_id(host_client):
    client, pool = host_client
    expires = datetime.now(timezone.utc) + timedelta(hours=24)

    # Stage the row that FakeConnection.fetchrow will return for the
    # INSERT...RETURNING. The conftest FakePool reads from fetch_rows[0].
    pool.conn.fetch_rows = [
        {
            'id': '11111111-1111-1111-1111-111111111111',
            'code': 'LAND-X1ZQ7K',
            'game': 'cannabis_knowledge',
            'status': 'lobby',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
            'expires_at': expires,
        }
    ]

    resp = client.post(
        '/api/trivia/rooms',
        json={
            'game': 'cannabis_knowledge',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
        },
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body['id'] == '11111111-1111-1111-1111-111111111111'
    assert body['code'] == 'LAND-X1ZQ7K'
    assert body['game'] == 'cannabis_knowledge'
    assert body['status'] == 'lobby'
    assert body['team_assignment'] == 'auto_balance'
    assert body['music_enabled'] is False
    assert body['late_join_allowed'] is False
    assert body['expires_at'].startswith(expires.isoformat()[:19])


def test_anon_join_invalid_code_format_returns_404(client):
    resp = client.post(
        '/api/trivia/rooms/INVALID/join',
        json={'display_name': 'Tester', 'role': None},
    )
    assert resp.status_code == 404


def test_anon_join_unknown_room_returns_404(client, db_pool):
    # FakePool returns None when fetch_rows is empty.
    db_pool.conn.fetch_rows = []
    resp = client.post(
        '/api/trivia/rooms/LAND-ZZZQ7K/join',
        json={'display_name': 'Tester', 'role': None},
    )
    assert resp.status_code == 404


def test_anon_join_returns_session_token(client, db_pool):
    expires = datetime.now(timezone.utc) + timedelta(hours=24)
    # First fetchrow -> room lookup; second fetchrow -> insert returning.
    # FakeConnection.fetchrow dispenses fetch_rows in order when multiple
    # entries are staged (see conftest.py).
    db_pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'code': 'LAND-X1ZQ7K',
            'game': 'cannabis_knowledge',
            'status': 'lobby',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
            'current_ordinal': 0,
            'expires_at': expires,
        },
        {'id': '33333333-3333-3333-3333-333333333333'},
    ]
    resp = client.post(
        '/api/trivia/rooms/LAND-X1ZQ7K/join',
        json={'display_name': 'Tester', 'role': None},
    )
    assert resp.status_code == 201, resp.text
    body = resp.json()
    assert body['player_id'] == '33333333-3333-3333-3333-333333333333'
    assert body['session_token']
    assert body['room']['code'] == 'LAND-X1ZQ7K'


def test_anon_join_late_blocked_when_disallowed(client, db_pool):
    expires = datetime.now(timezone.utc) + timedelta(hours=24)
    db_pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'code': 'LAND-X1ZQ7K',
            'game': 'cannabis_knowledge',
            'status': 'live',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
            'current_ordinal': 3,
            'expires_at': expires,
        },
    ]
    resp = client.post(
        '/api/trivia/rooms/LAND-X1ZQ7K/join',
        json={'display_name': 'Late', 'role': None},
    )
    assert resp.status_code == 403


def test_assign_teams_requires_auth(client):
    resp = client.post('/api/trivia/rooms/LAND-X1ZQ7K/assign-teams')
    assert resp.status_code == 401


def test_assign_teams_404_when_not_host(host_client):
    client, pool = host_client
    # Room exists but owned by different user.
    pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'host_user_id': '99999999-9999-9999-9999-999999999999',
            'team_assignment': 'auto_balance',
            'status': 'lobby',
        },
    ]
    resp = client.post('/api/trivia/rooms/LAND-X1ZQ7K/assign-teams')
    assert resp.status_code == 404


def test_assign_teams_409_when_not_lobby(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'host_user_id': '00000000-0000-0000-0000-000000000001',
            'team_assignment': 'auto_balance',
            'status': 'live',
        },
    ]
    resp = client.post('/api/trivia/rooms/LAND-X1ZQ7K/assign-teams')
    assert resp.status_code == 409


def test_assign_teams_free_pick_returns_empty(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'host_user_id': '00000000-0000-0000-0000-000000000001',
            'team_assignment': 'free_pick',
            'status': 'lobby',
        },
    ]
    resp = client.post('/api/trivia/rooms/LAND-X1ZQ7K/assign-teams')
    assert resp.status_code == 200
    assert resp.json() == {'teams': []}


def test_update_team_requires_session_token(client):
    resp = client.patch(
        "/api/trivia/teams/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        json={"name": "Gorilla", "avatar": "🦍", "is_ready": True},
    )
    # 403 because no session token presented
    assert resp.status_code == 403


def test_update_team_404_when_team_missing(client, db_pool):
    db_pool.conn.fetch_rows = [None]  # team lookup returns nothing
    resp = client.patch(
        "/api/trivia/teams/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        headers={"X-Anon-Session-Token": "tok-abc-123-def-456-ghi-789-jkl-mn0"},
        json={"name": "Gorilla", "avatar": "🦍", "is_ready": True},
    )
    assert resp.status_code == 404


def test_update_team_403_when_not_captain(client, db_pool):
    # Team exists with captain X. Token belongs to someone else.
    db_pool.conn.fetch_rows = [
        {
            "id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
            "room_id": "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr",
            "captain_player_id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
        },
        # Player row for captain (lookup by captain_player_id) returns a DIFFERENT token.
        {"anon_session_token": "tok-other-345-jkl-mno-pqr-stu-vw0-x1y"},
    ]
    resp = client.patch(
        "/api/trivia/teams/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        headers={"X-Anon-Session-Token": "tok-impostor-78-jkl-mno-pqr-stu-vw0-x1z"},
        json={"name": "Hijacked", "avatar": "😈", "is_ready": True},
    )
    assert resp.status_code == 403


def test_update_team_captain_succeeds(client, db_pool):
    db_pool.conn.fetch_rows = [
        {
            "id": "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
            "room_id": "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr",
            "captain_player_id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
        },
        {"anon_session_token": "tok-captain-abc-def-ghi-jkl-mno-pqr-stu1"},
    ]
    resp = client.patch(
        "/api/trivia/teams/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
        headers={"X-Anon-Session-Token": "tok-captain-abc-def-ghi-jkl-mno-pqr-stu1"},
        json={"name": "Gorilla Glue", "avatar": "🦍", "is_ready": True},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["name"] == "Gorilla Glue"
    assert body["avatar"] == "🦍"
    assert body["is_ready"] is True


def test_start_requires_auth(client):
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/start")
    assert resp.status_code == 401


def test_start_404_when_not_host(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "host_user_id": "99999999-9999-9999-9999-999999999999",
            "game": "cannabis_knowledge",
            "status": "lobby",
        },
    ]
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/start")
    assert resp.status_code == 404


def test_start_409_when_not_lobby(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "host_user_id": "00000000-0000-0000-0000-000000000001",
            "game": "cannabis_knowledge",
            "status": "live",
        },
    ]
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/start")
    assert resp.status_code == 409


def test_anon_join_emits_teams_updated_broadcast(client, db_pool, broadcast_spy):
    """After a successful join, the router fires a teams_updated broadcast
    on the room channel so any subscribed host/player pages can re-render
    the roster without a fresh GET. Task 5.3.
    """
    expires = datetime.now(timezone.utc) + timedelta(hours=24)
    db_pool.conn.fetch_rows = [
        {
            'id': '22222222-2222-2222-2222-222222222222',
            'code': 'LAND-X1ZQ7K',
            'game': 'cannabis_knowledge',
            'status': 'lobby',
            'team_assignment': 'auto_balance',
            'music_enabled': False,
            'late_join_allowed': False,
            'current_ordinal': 0,
            'expires_at': expires,
        },
        {'id': '33333333-3333-3333-3333-333333333333'},
    ]
    # The post-mutation teams-roster query uses fetch(), which we route to
    # ``fetchall_rows`` to avoid draining the fetchrow sequence above.
    db_pool.conn.fetchall_rows = []

    resp = client.post(
        '/api/trivia/rooms/LAND-X1ZQ7K/join',
        json={'display_name': 'Alice', 'role': None},
    )
    assert resp.status_code == 201, resp.text
    events = broadcast_spy.events_for('LAND-X1ZQ7K')
    assert any(e['event'] == 'teams_updated' for e in events), broadcast_spy.all


def test_lock_in_403_when_no_session_token(client):
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/lock-in",
        json={"chosen_index": 0},
    )
    # 403 because no header or 400 from missing required header - both acceptable.
    # Implementation should reject; document which.
    assert resp.status_code in (400, 403, 422)


def test_lock_in_403_when_not_captain(client, db_pool):
    # Multi-row dispense: player+team lookup row says current player is NOT captain.
    db_pool.conn.fetch_rows = [
        {
            "room_id": "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr",
            "current_ordinal": 3,
            "status": "live",
            "team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt",
            "captain_player_id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
            "player_id": "pppppppp-pppp-pppp-pppp-pppppppppppp",
        },
    ]
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/lock-in",
        headers={"X-Anon-Session-Token": "tok-not-captain-3-456-789-jkl-mno-pq1"},
        json={"chosen_index": 2},
    )
    assert resp.status_code == 403


def test_lock_in_409_when_game_not_live(client, db_pool):
    db_pool.conn.fetch_rows = [
        {
            "room_id": "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr",
            "current_ordinal": 0,
            "status": "lobby",
            "team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt",
            "captain_player_id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
            "player_id": "cccccccc-cccc-cccc-cccc-cccccccccccc",
        },
    ]
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/lock-in",
        headers={"X-Anon-Session-Token": "tok-captain-abc-def-ghi-jkl-mno-pqr-st1"},
        json={"chosen_index": 0},
    )
    assert resp.status_code == 409


def test_reveal_requires_auth(client):
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/reveal")
    assert resp.status_code == 401


def test_reveal_404_when_not_host(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "host_user_id": "99999999-9999-9999-9999-999999999999",
            "current_ordinal": 1,
        },
    ]
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/reveal")
    assert resp.status_code == 404


def test_advance_requires_auth(client):
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/advance")
    assert resp.status_code == 401


def test_advance_404_when_not_host(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "host_user_id": "99999999-9999-9999-9999-999999999999",
            "current_ordinal": 1,
        },
    ]
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/advance")
    assert resp.status_code == 404


def test_suggest_403_when_no_token(client):
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/suggest",
        json={"chosen_index": 2},
    )
    assert resp.status_code in (400, 403, 422)


def test_suggest_403_when_player_not_in_room(client, db_pool):
    db_pool.conn.fetch_rows = [None]  # player+room lookup returns nothing
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/suggest",
        headers={"X-Anon-Session-Token": "tok-impostor-3-4-5-6-7-8-9-0-1-2-3-4-5"},
        json={"chosen_index": 2},
    )
    assert resp.status_code == 403


def test_suggest_teammate_upserts_and_broadcasts(client, db_pool, broadcast_spy):
    """Any teammate can suggest an answer. Server records/overwrites the
    suggestion and broadcasts a tally event so the host sees live alignment.
    Task 6.5.
    """
    db_pool.conn.fetch_rows = [
        {
            "room_id": "rrrrrrrr-rrrr-rrrr-rrrr-rrrrrrrrrrrr",
            "current_ordinal": 3,
            "team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt",
            "player_id": "pppppppp-pppp-pppp-pppp-pppppppppppp",
        },
    ]
    # The tally query uses fetch(), routed to fetchall_rows in the mock.
    db_pool.conn.fetchall_rows = [
        {"chosen_index": 0, "n": 2},
        {"chosen_index": 2, "n": 1},
    ]
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/suggest",
        headers={"X-Anon-Session-Token": "tok-teammate-abc-def-ghi-jkl-mno-pqr-stu2"},
        json={"chosen_index": 2},
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["tally"] == {"0": 2, "2": 1}
    events = broadcast_spy.events_for("LAND-X1ZQ7K")
    suggestion_events = [e for e in events if e["event"] == "suggestion"]
    assert len(suggestion_events) == 1
    assert suggestion_events[0]["payload"]["type"] == "suggestion"
    assert suggestion_events[0]["payload"]["team_id"] == "tttttttt-tttt-tttt-tttt-tttttttttttt"
    assert suggestion_events[0]["payload"]["ordinal"] == 3
    assert suggestion_events[0]["payload"]["tally"] == {"0": 2, "2": 1}


def test_wrapup_404_when_room_missing(client, db_pool):
    db_pool.conn.fetch_rows = [None]
    resp = client.get("/api/trivia/rooms/LAND-NONE/wrapup")
    assert resp.status_code == 404


def test_wrapup_returns_breakdown(client, db_pool):
    db_pool.conn.fetch_rows = [
        {"id": "22222222-2222-2222-2222-222222222222", "game": "cannabis_knowledge"},
    ]
    db_pool.conn.fetchall_rows = [
        {
            "team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt",
            "name": "Gorilla Glue",
            "avatar": "G",
            "score": 1700,
            "topic": "cannabinoid_distinction",
            "source_course": "core-cannabis",
            "correct": 4,
            "total": 5,
        },
    ]
    resp = client.get("/api/trivia/rooms/LAND-X1ZQ7K/wrapup")
    assert resp.status_code == 200
    body = resp.json()
    assert body["game"] == "cannabis_knowledge"
    assert len(body["breakdown"]) == 1
    assert body["breakdown"][0]["name"] == "Gorilla Glue"


def test_skip_requires_auth(client):
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/skip")
    assert resp.status_code == 401


def test_replay_404_when_not_host(host_client):
    client, pool = host_client
    pool.conn.fetch_rows = [
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "host_user_id": "99999999-9999-9999-9999-999999999999",
            "current_ordinal": 1,
        },
    ]
    resp = client.post("/api/trivia/rooms/LAND-X1ZQ7K/replay")
    assert resp.status_code == 404


def test_score_adjust_requires_auth(client):
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/score-adjust",
        json={"team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt", "delta": 50},
    )
    assert resp.status_code == 401


def test_kick_requires_auth(client):
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/kick",
        json={"player_id": "pppppppp-pppp-pppp-pppp-pppppppppppp"},
    )
    assert resp.status_code == 401


def test_reassign_captain_requires_auth(client):
    resp = client.post(
        "/api/trivia/rooms/LAND-X1ZQ7K/reassign-captain",
        json={
            "team_id": "tttttttt-tttt-tttt-tttt-tttttttttttt",
            "new_captain_player_id": "pppppppp-pppp-pppp-pppp-pppppppppppp",
        },
    )
    assert resp.status_code == 401
