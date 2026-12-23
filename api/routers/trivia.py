"""Landrace Trivia HTTP API.

Hosts (logged-in Landrace Ops users) create rooms here. Players join via
the /api/trivia/rooms/{code}/join endpoint added in a later task. All
state transitions during gameplay go through this router so the FastAPI
service stays the single source of truth for scoring and game-state
validity.

Room codes look like LAND-XXXXXX where XXXXXX is 6 random uppercase
alphanumerics. The trivia_rooms table has a unique constraint on `code`
and a check constraint enforcing the regex, so we generate via
secrets.choice and retry on the rare collision via ON CONFLICT DO NOTHING.
"""
from __future__ import annotations

import random
import re
import secrets
import string
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from pydantic import BaseModel, Field

from api.auth import current_user
from api.db import get_pool
from api.trivia.broadcast import broadcast_room_event
from api.trivia.selection import NotEnoughQuestionsError, build_question_sequence
from api.trivia.scoring import points_for_answer
from api.trivia.sessions import generate_anon_session_token
from api.trivia.teams import balance_into_teams

router = APIRouter()

_CODE_CHARS = string.ascii_uppercase + string.digits
_CODE_RETRIES = 8
_CODE_PATTERN = re.compile(r'^LAND-[A-Z0-9]{6}$')


def _generate_code() -> str:
    suffix = ''.join(secrets.choice(_CODE_CHARS) for _ in range(6))
    return f'LAND-{suffix}'


async def _fetch_teams_roster(conn, room_id) -> list[dict[str, Any]]:
    """Return the current team roster for a room as a JSON-ready aggregate.

    Used by the teams_updated broadcast payload after any lobby mutation
    (join, assign-teams, update-team) so subscribed clients can re-render
    without an extra round-trip. Players join via a left-join so empty
    teams still show up with an empty ``players`` array.
    """
    rows = await conn.fetch(
        '''
        select t.id::text as id,
               t.name,
               t.avatar,
               t.is_ready,
               coalesce(
                 json_agg(p.display_name) filter (where p.id is not null),
                 '[]'::json
               ) as players,
               t.captain_player_id::text as captain_player_id
        from public.trivia_teams t
        left join public.trivia_players p on p.team_id = t.id
        where t.room_id = $1
        group by t.id
        order by t.created_at
        ''',
        room_id,
    )
    return [dict(r) for r in rows]


class CreateRoomBody(BaseModel):
    game: Literal['cannabis_knowledge', 'retail_operations']
    team_assignment: Literal['auto_balance', 'auto_by_role', 'free_pick']
    music_enabled: bool = False
    late_join_allowed: bool = False


class RoomResponse(BaseModel):
    id: str
    code: str
    game: str
    status: str
    team_assignment: str
    music_enabled: bool
    late_join_allowed: bool
    expires_at: str


@router.post(
    '/api/trivia/rooms',
    response_model=RoomResponse,
    status_code=status.HTTP_201_CREATED,
)
async def create_room(
    body: CreateRoomBody,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
) -> RoomResponse:
    async with pool.acquire() as conn:
        for _ in range(_CODE_RETRIES):
            code = _generate_code()
            row = await conn.fetchrow(
                '''
                insert into public.trivia_rooms
                  (code, host_user_id, game, team_assignment,
                   music_enabled, late_join_allowed)
                values ($1, $2, $3, $4, $5, $6)
                on conflict (code) do nothing
                returning id, code, game, status, team_assignment,
                          music_enabled, late_join_allowed, expires_at
                ''',
                code,
                user['id'],
                body.game,
                body.team_assignment,
                body.music_enabled,
                body.late_join_allowed,
            )
            if row:
                return RoomResponse(
                    id=str(row['id']),
                    code=row['code'],
                    game=row['game'],
                    status=row['status'],
                    team_assignment=row['team_assignment'],
                    music_enabled=row['music_enabled'],
                    late_join_allowed=row['late_join_allowed'],
                    expires_at=row['expires_at'].isoformat(),
                )
    raise HTTPException(
        status.HTTP_503_SERVICE_UNAVAILABLE,
        {'error': 'could_not_allocate_room_code'},
    )


class JoinBody(BaseModel):
    display_name: str = Field(min_length=1, max_length=40)
    role: str | None = Field(default=None, max_length=40)


class JoinResponse(BaseModel):
    player_id: str
    session_token: str
    room: RoomResponse


@router.post(
    '/api/trivia/rooms/{code}/join',
    response_model=JoinResponse,
    status_code=status.HTTP_201_CREATED,
)
async def join_room(code: str, body: JoinBody, pool=Depends(get_pool)) -> JoinResponse:
    if not _CODE_PATTERN.match(code):
        raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')

    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            '''
            select id, code, game, status, team_assignment, music_enabled,
                   late_join_allowed, current_ordinal, expires_at
            from public.trivia_rooms
            where code = $1 and status != 'expired' and expires_at > now()
            ''',
            code,
        )
        if not room:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')

        if (
            room['status'] in ('live', 'paused')
            and room['current_ordinal'] > 0
            and not room['late_join_allowed']
        ):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                'Joining is closed for this room',
            )
        if room['status'] == 'ended':
            raise HTTPException(status.HTTP_403_FORBIDDEN, 'Room has ended')

        token = generate_anon_session_token()
        player = await conn.fetchrow(
            '''
            insert into public.trivia_players
              (room_id, display_name, declared_role, anon_session_token)
            values ($1, $2, $3, $4)
            returning id
            ''',
            room['id'],
            body.display_name,
            body.role,
            token,
        )

    # Broadcast the new roster after the write transaction has committed.
    # Best-effort: _send_realtime_broadcast soft-fails on missing env vars.
    async with pool.acquire() as conn:
        teams_payload = await _fetch_teams_roster(conn, room['id'])
    await broadcast_room_event(
        code=code,
        event_type='teams_updated',
        payload={'type': 'teams_updated', 'teams': teams_payload},
    )

    return JoinResponse(
        player_id=str(player['id']),
        session_token=token,
        room=RoomResponse(
            id=str(room['id']),
            code=room['code'],
            game=room['game'],
            status=room['status'],
            team_assignment=room['team_assignment'],
            music_enabled=room['music_enabled'],
            late_join_allowed=room['late_join_allowed'],
            expires_at=room['expires_at'].isoformat(),
        ),
    )


@router.post('/api/trivia/rooms/{code}/assign-teams')
async def assign_teams(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            '''
            select id, host_user_id, team_assignment, status
            from public.trivia_rooms
            where code = $1
            ''',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        if room['status'] != 'lobby':
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                'Teams can only be assigned in the lobby',
            )

        free_pick = room['team_assignment'] == 'free_pick'

        if not free_pick:
            players = await conn.fetch(
                '''
                select id::text, display_name, declared_role
                from public.trivia_players
                where room_id = $1 and team_id is null
                order by joined_at
                ''',
                room['id'],
            )
            balanced = balance_into_teams(
                [
                    {'id': p['id'], 'name': p['display_name'], 'role': p['declared_role']}
                    for p in players
                ],
                mode=room['team_assignment'],
                team_size_target=4,
            )

            teams_payload: list[dict[str, Any]] = []
            for idx, team in enumerate(balanced):
                team_row = await conn.fetchrow(
                    '''
                    insert into public.trivia_teams (room_id, name, avatar)
                    values ($1, $2, $3)
                    returning id::text
                    ''',
                    room['id'], f'Team {idx + 1}', '🌿',
                )
                team_id = team_row['id']
                player_ids = [p['id'] for p in team['players']]
                if player_ids:
                    await conn.execute(
                        'update public.trivia_players set team_id = $1 where id = any($2::uuid[])',
                        team_id, player_ids,
                    )
                    captain_id = player_ids[0]
                    await conn.execute(
                        'update public.trivia_teams set captain_player_id = $1 where id = $2',
                        captain_id, team_id,
                    )
                else:
                    captain_id = None
                teams_payload.append({
                    'id': team_id,
                    'name': f'Team {idx + 1}',
                    'players': team['players'],
                    'captain_player_id': captain_id,
                })
        else:
            teams_payload = []

    # Broadcast the new roster after the write transaction has committed.
    # Both free_pick and the normal flow emit teams_updated so subscribed
    # clients re-render consistently.
    async with pool.acquire() as conn:
        roster = await _fetch_teams_roster(conn, room['id'])
    await broadcast_room_event(
        code=code,
        event_type='teams_updated',
        payload={'type': 'teams_updated', 'teams': roster},
    )

    if free_pick:
        return {'teams': []}
    return {'teams': teams_payload}


class TeamUpdateBody(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    avatar: str = Field(min_length=1, max_length=40)
    is_ready: bool


@router.patch('/api/trivia/teams/{team_id}')
async def update_team(
    team_id: str,
    body: TeamUpdateBody,
    x_anon_session_token: str | None = Header(default=None, alias='X-Anon-Session-Token'),
    pool=Depends(get_pool),
):
    if not x_anon_session_token:
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'Session token required')

    async with pool.acquire() as conn:
        team = await conn.fetchrow(
            'select id, room_id, captain_player_id from public.trivia_teams where id = $1',
            team_id,
        )
        if not team:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Team not found')

        captain = await conn.fetchrow(
            'select anon_session_token from public.trivia_players where id = $1',
            team['captain_player_id'],
        )
        if not captain or captain['anon_session_token'] != x_anon_session_token:
            raise HTTPException(status.HTTP_403_FORBIDDEN, 'Only the captain can update the team')

        await conn.execute(
            '''
            update public.trivia_teams
            set name = $1, avatar = $2, is_ready = $3
            where id = $4
            ''',
            body.name, body.avatar, body.is_ready, team_id,
        )
        # Resolve the room code while we still have the connection so the
        # post-commit broadcast can address the right channel.
        room_code = await conn.fetchval(
            'select code from public.trivia_rooms where id = $1',
            team['room_id'],
        )

    # Broadcast the updated roster after commit. Best-effort - soft-fails
    # on missing Realtime env vars.
    async with pool.acquire() as conn:
        roster = await _fetch_teams_roster(conn, team['room_id'])
    if room_code:
        await broadcast_room_event(
            code=room_code,
            event_type='teams_updated',
            payload={'type': 'teams_updated', 'teams': roster},
        )

    return {
        'id': team_id,
        'name': body.name,
        'avatar': body.avatar,
        'is_ready': body.is_ready,
    }


@router.post('/api/trivia/rooms/{code}/start')
async def start_room(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: transition lobby -> live and seed the 20-question sequence.

    Validates host ownership and lobby status, then in a single transaction
    builds a deduped 20-question sequence (skipping any question used in the
    last 30 days for this game), inserts the rows, and flips the room to
    status='live' with current_ordinal=1. After commit, fetches the first
    question's full payload and broadcasts a ``question_advance`` event so
    subscribed clients can render the opening question.
    """
    async with pool.acquire() as conn:
        async with conn.transaction():
            room = await conn.fetchrow(
                '''
                select id, host_user_id, game, status
                from public.trivia_rooms
                where code = $1
                for update
                ''',
                code,
            )
            if not room or str(room['host_user_id']) != user['id']:
                raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
            if room['status'] != 'lobby':
                raise HTTPException(
                    status.HTTP_409_CONFLICT,
                    'Game has already started',
                )

            bank_rows = await conn.fetch(
                '''
                select id, difficulty, topic
                from public.trivia_questions
                where game = $1 and retired_at is null
                ''',
                room['game'],
            )
            seen_rows = await conn.fetch(
                '''
                select distinct seq.question_id
                from public.trivia_question_sequence seq
                join public.trivia_rooms r on r.id = seq.room_id
                where r.game = $1 and r.ended_at > now() - interval '30 days'
                ''',
                room['game'],
            )
            seen_ids = {r['question_id'] for r in seen_rows}

            try:
                sequence = build_question_sequence(
                    [dict(b) for b in bank_rows],
                    seen_ids=seen_ids,
                    rng=random.Random(),
                )
            except NotEnoughQuestionsError as exc:
                raise HTTPException(status.HTTP_409_CONFLICT, str(exc))

            for q in sequence:
                await conn.execute(
                    '''
                    insert into public.trivia_question_sequence
                      (room_id, ordinal, question_id, round, slot, is_speed)
                    values ($1, $2, $3, $4, $5, $6)
                    ''',
                    room['id'], q['ordinal'], q['question_id'],
                    q['round'], q['slot'], q['is_speed'],
                )

            await conn.execute(
                '''
                update public.trivia_rooms
                set status = 'live',
                    started_at = now(),
                    current_ordinal = 1,
                    current_phase = 'question'
                where id = $1
                ''',
                room['id'],
            )

    # After commit, fetch the first question and broadcast it.
    async with pool.acquire() as conn:
        first = await conn.fetchrow(
            '''
            select s.ordinal, s.round, s.slot, s.is_speed,
                   q.id, q.stem, q.options, q.tts_url
            from public.trivia_question_sequence s
            join public.trivia_questions q on q.id = s.question_id
            where s.room_id = $1 and s.ordinal = 1
            ''',
            room['id'],
        )

    if first:
        await broadcast_room_event(
            code=code,
            event_type='question_advance',
            payload={
                'type': 'question_advance',
                'ordinal': first['ordinal'],
                'question_id': first['id'],
                'stem': first['stem'],
                'options': first['options'],
                'round': first['round'],
                'slot': first['slot'],
                'is_speed': first['is_speed'],
                'tts_url': first['tts_url'],
            },
        )

    return {'status': 'live', 'current_ordinal': 1}


class LockInBody(BaseModel):
    chosen_index: int = Field(ge=0, le=3)


@router.post('/api/trivia/rooms/{code}/lock-in')
async def lock_in(
    code: str,
    body: LockInBody,
    x_anon_session_token: str | None = Header(default=None, alias='X-Anon-Session-Token'),
    pool=Depends(get_pool),
):
    """Captain-only: submit the team's answer for the current question.

    Validates the room is live, the requester's session token belongs to
    the team's captain, and no answer has already been locked in for this
    team at the current ordinal. On success, writes ``trivia_answers`` and
    bumps ``trivia_teams.score`` (and ``speed_correct_count`` on a correct
    speed-round answer) in a single transaction.
    """
    if not x_anon_session_token:
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'Session token required')

    async with pool.acquire() as conn:
        async with conn.transaction():
            row = await conn.fetchrow(
                '''
                select r.id as room_id, r.current_ordinal, r.status,
                       p.team_id, t.captain_player_id, p.id as player_id
                from public.trivia_rooms r
                join public.trivia_players p on p.room_id = r.id
                left join public.trivia_teams t on t.id = p.team_id
                where r.code = $1 and p.anon_session_token = $2
                ''',
                code, x_anon_session_token,
            )
            if not row:
                raise HTTPException(status.HTTP_403_FORBIDDEN, 'Not in this room')
            if row['captain_player_id'] != row['player_id']:
                raise HTTPException(status.HTTP_403_FORBIDDEN, 'Only the captain can lock in')
            if row['status'] != 'live':
                raise HTTPException(status.HTTP_409_CONFLICT, 'Game is not live')

            existing = await conn.fetchrow(
                '''
                select id from public.trivia_answers
                where room_id = $1 and team_id = $2 and ordinal = $3
                ''',
                row['room_id'], row['team_id'], row['current_ordinal'],
            )
            if existing:
                raise HTTPException(status.HTTP_409_CONFLICT, 'Already locked in for this question')

            seq = await conn.fetchrow(
                '''
                select s.question_id, q.correct_index, q.difficulty, s.is_speed
                from public.trivia_question_sequence s
                join public.trivia_questions q on q.id = s.question_id
                where s.room_id = $1 and s.ordinal = $2
                ''',
                row['room_id'], row['current_ordinal'],
            )
            is_correct = (body.chosen_index == seq['correct_index'])
            points = points_for_answer(difficulty=seq['difficulty'], is_correct=is_correct)

            await conn.execute(
                '''
                insert into public.trivia_answers
                  (room_id, team_id, ordinal, chosen_index, captain_player_id,
                   is_correct, points_awarded)
                values ($1, $2, $3, $4, $5, $6, $7)
                ''',
                row['room_id'], row['team_id'], row['current_ordinal'],
                body.chosen_index, row['player_id'], is_correct, points,
            )
            await conn.execute(
                '''
                update public.trivia_teams
                set score = score + $1,
                    speed_correct_count = speed_correct_count + case when $2 and $3 then 1 else 0 end
                where id = $4
                ''',
                points, seq['is_speed'], is_correct, row['team_id'],
            )

    return {'is_correct': is_correct, 'points_awarded': points}


@router.post('/api/trivia/rooms/{code}/reveal')
async def reveal(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: flip the room into the reveal phase for the current question.

    Pulls the correct_index + explanation + source attribution from the
    question bank and a per-team correctness map from trivia_answers, then
    broadcasts a single 'reveal' event after the DB transaction closes so
    clients can render the answer screen.
    """
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, host_user_id, current_ordinal from public.trivia_rooms where code = $1',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')

        seq = await conn.fetchrow(
            '''
            select q.correct_index, q.explanation, q.source_course, q.source_lesson
            from public.trivia_question_sequence s
            join public.trivia_questions q on q.id = s.question_id
            where s.room_id = $1 and s.ordinal = $2
            ''',
            room['id'], room['current_ordinal'],
        )
        per_team = await conn.fetch(
            '''
            select team_id::text as team_id, is_correct
            from public.trivia_answers
            where room_id = $1 and ordinal = $2
            ''',
            room['id'], room['current_ordinal'],
        )
        await conn.execute(
            "update public.trivia_rooms set current_phase = 'reveal' where id = $1",
            room['id'],
        )

    if seq:
        await broadcast_room_event(
            code=code,
            event_type='reveal',
            payload={
                'type': 'reveal',
                'ordinal': room['current_ordinal'],
                'correct_index': seq['correct_index'],
                'explanation': seq['explanation'],
                'source_course': seq['source_course'],
                'source_lesson': seq['source_lesson'],
                'per_team_correct': {r['team_id']: r['is_correct'] for r in per_team},
            },
        )
    return {'phase': 'reveal'}


@router.post('/api/trivia/rooms/{code}/advance')
async def advance(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: move the room forward one step in the game flow.

    Three possible transitions, picked by where we are in the sequence:
      - slot 5 of a round (and not the final ordinal): broadcast a
        round-end 'leaderboard' event and park in current_phase='leaderboard'.
      - past ordinal 20: end the game (status='ended', ended_at=now()) and
        broadcast 'game_ended' with the final standings.
      - otherwise: bump current_ordinal and broadcast 'question_advance'
        with the next question payload.
    """
    async with pool.acquire() as conn:
        async with conn.transaction():
            room = await conn.fetchrow(
                '''
                select id, host_user_id, current_ordinal
                from public.trivia_rooms
                where code = $1 for update
                ''',
                code,
            )
            if not room or str(room['host_user_id']) != user['id']:
                raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')

            this_q = await conn.fetchrow(
                'select round, slot from public.trivia_question_sequence where room_id = $1 and ordinal = $2',
                room['id'], room['current_ordinal'],
            )
            next_ordinal = room['current_ordinal'] + 1

            if this_q and this_q['slot'] == 5 and next_ordinal <= 20:
                next_phase = 'leaderboard'
            elif next_ordinal > 20:
                next_phase = 'wrapup'
            else:
                next_phase = 'question'

            if next_ordinal > 20:
                await conn.execute(
                    "update public.trivia_rooms set status = 'ended', ended_at = now(), current_phase = $1 where id = $2",
                    next_phase, room['id'],
                )
            else:
                await conn.execute(
                    'update public.trivia_rooms set current_ordinal = $1, current_phase = $2 where id = $3',
                    next_ordinal, next_phase, room['id'],
                )

    # Post-commit broadcasts based on the next phase.
    if next_ordinal > 20:
        async with pool.acquire() as conn:
            final_teams = await conn.fetch(
                '''
                select id::text as id, name, avatar, score
                from public.trivia_teams
                where room_id = $1
                order by score desc, name
                ''',
                room['id'],
            )
        await broadcast_room_event(
            code=code,
            event_type='game_ended',
            payload={'type': 'game_ended', 'final': [dict(t) for t in final_teams]},
        )
        return {'phase': 'ended'}

    if this_q and this_q['slot'] == 5:
        async with pool.acquire() as conn:
            teams = await conn.fetch(
                '''
                select id::text as id, name, avatar, score
                from public.trivia_teams
                where room_id = $1
                order by score desc, name
                ''',
                room['id'],
            )
        await broadcast_room_event(
            code=code,
            event_type='leaderboard',
            payload={
                'type': 'leaderboard',
                'round': this_q['round'],
                'teams': [dict(t) for t in teams],
            },
        )
        return {'phase': 'leaderboard'}

    # Advance to next question.
    async with pool.acquire() as conn:
        nxt = await conn.fetchrow(
            '''
            select s.ordinal, s.round, s.slot, s.is_speed,
                   q.id, q.stem, q.options, q.tts_url
            from public.trivia_question_sequence s
            join public.trivia_questions q on q.id = s.question_id
            where s.room_id = $1 and s.ordinal = $2
            ''',
            room['id'], next_ordinal,
        )
    if nxt:
        await broadcast_room_event(
            code=code,
            event_type='question_advance',
            payload={
                'type': 'question_advance',
                'ordinal': nxt['ordinal'],
                'question_id': nxt['id'],
                'stem': nxt['stem'],
                'options': nxt['options'],
                'round': nxt['round'],
                'slot': nxt['slot'],
                'is_speed': nxt['is_speed'],
                'tts_url': nxt['tts_url'],
            },
        )
    return {'phase': 'question', 'ordinal': next_ordinal}


class SuggestBody(BaseModel):
    chosen_index: int = Field(ge=0, le=3)


@router.post('/api/trivia/rooms/{code}/suggest')
async def suggest(
    code: str,
    body: SuggestBody,
    x_anon_session_token: str | None = Header(default=None, alias='X-Anon-Session-Token'),
    pool=Depends(get_pool),
):
    """Teammate: submit a silent suggestion for the current question.

    Any teammate (not just the captain) can POST their suggested answer index.
    The server records/overwrites their suggestion in the trivia_suggestions
    table and broadcasts a 'suggestion' event with the team's aggregated tally
    for the host to display in real-time.

    Validates:
      - Session token is provided
      - Player exists in a live room
      - One suggestion per player per question (ON CONFLICT UPSERT)

    Broadcasts a 'suggestion' event with tally_dict: {chosen_index: count}.
    """
    if not x_anon_session_token:
        raise HTTPException(status.HTTP_403_FORBIDDEN, 'Session token required')

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            select r.id as room_id, r.current_ordinal, p.team_id, p.id as player_id
            from public.trivia_rooms r
            join public.trivia_players p on p.room_id = r.id
            where r.code = $1 and p.anon_session_token = $2 and r.status = 'live'
            ''',
            code, x_anon_session_token,
        )
        if not row:
            raise HTTPException(status.HTTP_403_FORBIDDEN, 'Not in this room or game not live')

        await conn.execute(
            '''
            insert into public.trivia_suggestions (room_id, ordinal, player_id, team_id, chosen_index)
            values ($1, $2, $3, $4, $5)
            on conflict (room_id, ordinal, player_id) do update set
              chosen_index = excluded.chosen_index,
              suggested_at = now()
            ''',
            row['room_id'], row['current_ordinal'], row['player_id'],
            row['team_id'], body.chosen_index,
        )
        tally_rows = await conn.fetch(
            '''
            select chosen_index, count(*) as n
            from public.trivia_suggestions
            where room_id = $1 and ordinal = $2 and team_id = $3
            group by chosen_index
            ''',
            row['room_id'], row['current_ordinal'], row['team_id'],
        )
        tally_dict = {str(t['chosen_index']): t['n'] for t in tally_rows}

    await broadcast_room_event(
        code=code,
        event_type='suggestion',
        payload={
            'type': 'suggestion',
            'team_id': str(row['team_id']),
            'ordinal': row['current_ordinal'],
            'tally': tally_dict,
        },
    )
    return {'tally': tally_dict}


@router.get('/api/trivia/rooms/{code}/wrapup')
async def wrapup(code: str, pool=Depends(get_pool)):
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, game from public.trivia_rooms where code = $1',
            code,
        )
        if not room:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        breakdown = await conn.fetch(
            '''
            select t.id::text as team_id, t.name, t.avatar, t.score,
                   q.topic, q.source_course,
                   sum(case when a.is_correct then 1 else 0 end) as correct,
                   count(*) as total
            from public.trivia_teams t
            join public.trivia_answers a on a.team_id = t.id
            join public.trivia_question_sequence s on s.room_id = a.room_id and s.ordinal = a.ordinal
            join public.trivia_questions q on q.id = s.question_id
            where t.room_id = $1
            group by t.id, q.topic, q.source_course
            order by t.score desc, t.name, q.topic
            ''',
            room['id'],
        )
    return {
        'game': room['game'],
        'breakdown': [dict(r) for r in breakdown],
    }


class ScoreAdjustBody(BaseModel):
    team_id: str
    delta: int


class KickBody(BaseModel):
    player_id: str


class ReassignCaptainBody(BaseModel):
    team_id: str
    new_captain_player_id: str


@router.post('/api/trivia/rooms/{code}/skip')
async def skip(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: jump to reveal phase even if not all teams answered.

    Identical effect to ``reveal``; delegates to the existing handler so
    behavior stays in lockstep.
    """
    return await reveal(code=code, user=user, pool=pool)


@router.post('/api/trivia/rooms/{code}/replay')
async def replay(
    code: str,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: re-broadcast the current question_advance event."""
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, host_user_id, current_ordinal from public.trivia_rooms where code = $1',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        q = await conn.fetchrow(
            '''
            select s.ordinal, s.round, s.slot, s.is_speed,
                   q.id, q.stem, q.options, q.tts_url
            from public.trivia_question_sequence s
            join public.trivia_questions q on q.id = s.question_id
            where s.room_id = $1 and s.ordinal = $2
            ''',
            room['id'], room['current_ordinal'],
        )
    if q:
        await broadcast_room_event(
            code=code,
            event_type='question_advance',
            payload={
                'type': 'question_advance',
                'ordinal': q['ordinal'],
                'question_id': q['id'],
                'stem': q['stem'],
                'options': q['options'],
                'round': q['round'],
                'slot': q['slot'],
                'is_speed': q['is_speed'],
                'tts_url': q['tts_url'],
                'is_replay': True,
            },
        )
    return {'phase': 'question', 'replay': True}


@router.post('/api/trivia/rooms/{code}/score-adjust')
async def score_adjust(
    code: str,
    body: ScoreAdjustBody,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: nudge a team's score by an arbitrary integer delta."""
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, host_user_id from public.trivia_rooms where code = $1',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        await conn.execute(
            'update public.trivia_teams set score = score + $1 where id = $2 and room_id = $3',
            body.delta, body.team_id, room['id'],
        )
    return {'team_id': body.team_id, 'delta': body.delta}


@router.post('/api/trivia/rooms/{code}/kick')
async def kick_player(
    code: str,
    body: KickBody,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: remove a player from the room and broadcast a kick event."""
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, host_user_id from public.trivia_rooms where code = $1',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        await conn.execute(
            'delete from public.trivia_players where id = $1 and room_id = $2',
            body.player_id, room['id'],
        )
    await broadcast_room_event(
        code=code,
        event_type='kicked',
        payload={'type': 'kicked', 'player_id': body.player_id},
    )
    return {'player_id': body.player_id, 'kicked': True}


@router.post('/api/trivia/rooms/{code}/reassign-captain')
async def reassign_captain(
    code: str,
    body: ReassignCaptainBody,
    user: dict = Depends(current_user),
    pool=Depends(get_pool),
):
    """Host-only: swap the captain on a team and broadcast the change."""
    async with pool.acquire() as conn:
        room = await conn.fetchrow(
            'select id, host_user_id from public.trivia_rooms where code = $1',
            code,
        )
        if not room or str(room['host_user_id']) != user['id']:
            raise HTTPException(status.HTTP_404_NOT_FOUND, 'Room not found')
        await conn.execute(
            'update public.trivia_teams set captain_player_id = $1 where id = $2 and room_id = $3',
            body.new_captain_player_id, body.team_id, room['id'],
        )
    await broadcast_room_event(
        code=code,
        event_type='captain_reassigned',
        payload={
            'type': 'captain_reassigned',
            'team_id': body.team_id,
            'new_captain_player_id': body.new_captain_player_id,
        },
    )
    return {'team_id': body.team_id, 'new_captain_player_id': body.new_captain_player_id}
