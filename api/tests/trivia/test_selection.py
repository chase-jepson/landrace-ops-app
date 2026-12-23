"""Test the question-selection function.

A 20-question game is 4 rounds of 5. Per round: 2 easy + 2 medium + 1 hard.
Slot 4 of each round is the speed question (always medium).
"""
from __future__ import annotations

import random

import pytest

from api.trivia.selection import build_question_sequence, NotEnoughQuestionsError


@pytest.fixture
def fake_bank():
    """A synthetic bank with enough questions of each tier."""
    bank = []
    for i in range(1, 31):
        bank.append({'id': f'ck-e{i:03d}', 'difficulty': 'easy', 'topic': 'plant_biology'})
    for i in range(1, 31):
        bank.append({'id': f'ck-m{i:03d}', 'difficulty': 'medium', 'topic': 'pharmacology'})
    for i in range(1, 16):
        bank.append({'id': f'ck-h{i:03d}', 'difficulty': 'hard', 'topic': 'cannabinoid_distinction'})
    return bank


def test_sequence_has_20_questions(fake_bank):
    seq = build_question_sequence(fake_bank, seen_ids=set(), rng=random.Random(42))
    assert len(seq) == 20


def test_sequence_per_round_distribution(fake_bank):
    seq = build_question_sequence(fake_bank, seen_ids=set(), rng=random.Random(42))
    for round_num in (1, 2, 3, 4):
        round_qs = [q for q in seq if q['round'] == round_num]
        assert len(round_qs) == 5, f'round {round_num} has {len(round_qs)} questions'
        diffs = [q['difficulty'] for q in round_qs]
        assert diffs.count('easy') == 2
        assert diffs.count('medium') == 2
        assert diffs.count('hard') == 1


def test_slot_4_is_always_speed_and_medium(fake_bank):
    seq = build_question_sequence(fake_bank, seen_ids=set(), rng=random.Random(42))
    speed_qs = [q for q in seq if q['is_speed']]
    assert len(speed_qs) == 4
    for q in speed_qs:
        assert q['slot'] == 4
        assert q['difficulty'] == 'medium'


def test_seen_ids_are_excluded(fake_bank):
    seen = {'ck-e001', 'ck-e002', 'ck-m001'}
    seq = build_question_sequence(fake_bank, seen_ids=seen, rng=random.Random(42))
    chosen_ids = {q['question_id'] for q in seq}
    assert seen.isdisjoint(chosen_ids)


def test_not_enough_questions_raises(fake_bank):
    tiny_bank = [q for q in fake_bank if q['difficulty'] == 'easy'][:4]
    with pytest.raises(NotEnoughQuestionsError):
        build_question_sequence(tiny_bank, seen_ids=set(), rng=random.Random(42))


def test_sequence_is_deterministic_given_seed(fake_bank):
    seq_a = build_question_sequence(fake_bank, seen_ids=set(), rng=random.Random(42))
    seq_b = build_question_sequence(fake_bank, seen_ids=set(), rng=random.Random(42))
    assert [q['question_id'] for q in seq_a] == [q['question_id'] for q in seq_b]
