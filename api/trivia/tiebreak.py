"""Final-standings ranking for Landrace Trivia.

Tiebreak order:
1. Score (descending)
2. Speed-question correct count (descending)
3. Cumulative speed-question time (ascending - faster wins)
4. Marked as tied (sudden-death tiebreaker fires separately)
"""
from __future__ import annotations

from typing import Any


def rank_teams(teams: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Rank teams by score, speed correct count, then speed time.

    Args:
        teams: List of team dicts with 'score', 'speed_correct_count',
               'speed_total_time_ms' keys.

    Returns:
        Sorted list of teams with 'is_tied_with_next' flag added to each.
    """
    sorted_teams = sorted(
        teams,
        key=lambda t: (
            -t['score'],
            -t['speed_correct_count'],
            t['speed_total_time_ms'],
        ),
    )
    result: list[dict[str, Any]] = []
    for i, t in enumerate(sorted_teams):
        tied_with_next = False
        if i + 1 < len(sorted_teams):
            n = sorted_teams[i + 1]
            tied_with_next = (
                t['score'] == n['score']
                and t['speed_correct_count'] == n['speed_correct_count']
                and t['speed_total_time_ms'] == n['speed_total_time_ms']
            )
        result.append({**t, 'is_tied_with_next': tied_with_next})
    return result
