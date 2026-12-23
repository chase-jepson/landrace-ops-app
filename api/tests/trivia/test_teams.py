from __future__ import annotations

import pytest

from api.trivia.teams import balance_into_teams


def test_8_players_auto_balance_makes_4_teams_of_2():
    players = [
        {'id': f'p{i}', 'name': f'Player {i}', 'role': None}
        for i in range(8)
    ]
    teams = balance_into_teams(players, mode='auto_balance', team_size_target=2)
    assert len(teams) == 4
    for team in teams:
        assert len(team['players']) == 2


def test_7_players_auto_balance_one_team_short():
    players = [{'id': f'p{i}', 'name': f'P{i}', 'role': None} for i in range(7)]
    teams = balance_into_teams(players, mode='auto_balance', team_size_target=2)
    sizes = sorted(len(t['players']) for t in teams)
    assert sizes == [1, 2, 2, 2]  # 4 teams, one short


def test_auto_by_role_distributes_roles():
    players = [
        {'id': 'p1', 'name': 'A', 'role': 'inventory_manager'},
        {'id': 'p2', 'name': 'B', 'role': 'buyer'},
        {'id': 'p3', 'name': 'C', 'role': 'leadership'},
        {'id': 'p4', 'name': 'D', 'role': 'floor_manager'},
        {'id': 'p5', 'name': 'E', 'role': 'inventory_manager'},
        {'id': 'p6', 'name': 'F', 'role': 'buyer'},
        {'id': 'p7', 'name': 'G', 'role': 'leadership'},
        {'id': 'p8', 'name': 'H', 'role': 'floor_manager'},
    ]
    teams = balance_into_teams(players, mode='auto_by_role', team_size_target=4)
    assert len(teams) == 2
    for team in teams:
        roles = {p['role'] for p in team['players']}
        assert len(roles) == 4  # one of each role


def test_free_pick_returns_empty_team_slots():
    teams = balance_into_teams([], mode='free_pick', team_size_target=4)
    assert teams == []  # free_pick lets players create teams as they join


def test_invalid_mode_raises():
    with pytest.raises(ValueError):
        balance_into_teams([], mode='nonsense', team_size_target=2)
