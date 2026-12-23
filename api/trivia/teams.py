"""Team-assignment policies for Landrace Trivia.

Three modes:
- auto_balance: split players evenly across teams by headcount.
- auto_by_role: cycle through declared roles so each team has a mixed roster.
- free_pick: return no preset teams; players create + join teams in the lobby.
"""
from __future__ import annotations

import math
from collections import defaultdict
from typing import Any


def balance_into_teams(
    players: list[dict[str, Any]],
    mode: str,
    team_size_target: int,
) -> list[dict[str, Any]]:
    if mode == 'free_pick':
        return []
    if mode not in ('auto_balance', 'auto_by_role'):
        raise ValueError(f'unknown team-assignment mode: {mode}')
    if not players:
        return []

    num_teams = max(1, math.ceil(len(players) / team_size_target))

    if mode == 'auto_balance':
        teams: list[list[dict[str, Any]]] = [[] for _ in range(num_teams)]
        for idx, player in enumerate(players):
            teams[idx % num_teams].append(player)
        return [{'players': team_players} for team_players in teams]

    # auto_by_role: bucket by role, then distribute each role's players
    # across teams round-robin to maximize role variety per team.
    role_buckets: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for player in players:
        role_buckets[player.get('role') or 'unspecified'].append(player)

    teams = [[] for _ in range(num_teams)]
    # For each role, distribute its players round-robin across teams.
    for role in sorted(role_buckets.keys()):
        for team_idx, player in enumerate(role_buckets[role]):
            teams[team_idx % num_teams].append(player)

    return [{'players': team_players} for team_players in teams]
