from __future__ import annotations

import pytest

from api.trivia.scoring import points_for_answer


def test_correct_easy_is_100():
    assert points_for_answer(difficulty='easy', is_correct=True) == 100


def test_correct_medium_is_150():
    assert points_for_answer(difficulty='medium', is_correct=True) == 150


def test_correct_hard_is_200():
    assert points_for_answer(difficulty='hard', is_correct=True) == 200


def test_wrong_answer_is_zero():
    for diff in ('easy', 'medium', 'hard'):
        assert points_for_answer(difficulty=diff, is_correct=False) == 0


def test_unknown_difficulty_raises():
    with pytest.raises(ValueError):
        points_for_answer(difficulty='nonsense', is_correct=True)
