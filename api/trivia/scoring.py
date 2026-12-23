"""Scoring math for Landrace Trivia.

No speed bonus, no streak bonus, no final-question multiplier. The base points
table is the only scoring surface. Speed questions record a timestamp but
contribute their base medium-difficulty value to the score.
"""
from __future__ import annotations

_BASE_POINTS = {
    'easy': 100,
    'medium': 150,
    'hard': 200,
}


def points_for_answer(*, difficulty: str, is_correct: bool) -> int:
    if difficulty not in _BASE_POINTS:
        raise ValueError(f'unknown difficulty: {difficulty}')
    return _BASE_POINTS[difficulty] if is_correct else 0
