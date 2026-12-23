from __future__ import annotations

from api.trivia.tiebreak import rank_teams


def test_no_tie_returns_score_order():
    teams = [
        {'id': 't1', 'score': 1500, 'speed_correct_count': 3, 'speed_total_time_ms': 30000},
        {'id': 't2', 'score': 1200, 'speed_correct_count': 4, 'speed_total_time_ms': 20000},
    ]
    ranked = rank_teams(teams)
    assert ranked[0]['id'] == 't1'
    assert ranked[1]['id'] == 't2'


def test_tied_score_breaks_by_speed_correct_count():
    teams = [
        {'id': 't1', 'score': 1500, 'speed_correct_count': 3, 'speed_total_time_ms': 30000},
        {'id': 't2', 'score': 1500, 'speed_correct_count': 4, 'speed_total_time_ms': 30000},
    ]
    ranked = rank_teams(teams)
    assert ranked[0]['id'] == 't2'


def test_tied_score_and_speed_count_breaks_by_speed_time():
    teams = [
        {'id': 't1', 'score': 1500, 'speed_correct_count': 4, 'speed_total_time_ms': 30000},
        {'id': 't2', 'score': 1500, 'speed_correct_count': 4, 'speed_total_time_ms': 22000},
    ]
    ranked = rank_teams(teams)
    assert ranked[0]['id'] == 't2'


def test_full_tie_returns_tie_flag():
    teams = [
        {'id': 't1', 'score': 1500, 'speed_correct_count': 4, 'speed_total_time_ms': 25000},
        {'id': 't2', 'score': 1500, 'speed_correct_count': 4, 'speed_total_time_ms': 25000},
    ]
    ranked = rank_teams(teams)
    assert ranked[0]['is_tied_with_next'] is True
