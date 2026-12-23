"""Pure function to build a 20-question sequence for a Landrace Trivia room.

4 rounds x 5 questions. Per round: 2 easy + 2 medium + 1 hard.
Slot 4 of each round is the speed question and is always medium-difficulty.
"""
from __future__ import annotations

import random
from typing import Any


class NotEnoughQuestionsError(Exception):
    pass


def build_question_sequence(
    bank: list[dict[str, Any]],
    seen_ids: set[str],
    rng: random.Random,
) -> list[dict[str, Any]]:
    eligible = [q for q in bank if q['id'] not in seen_ids]

    easy_pool = [q for q in eligible if q['difficulty'] == 'easy']
    medium_pool = [q for q in eligible if q['difficulty'] == 'medium']
    hard_pool = [q for q in eligible if q['difficulty'] == 'hard']

    if len(easy_pool) < 8 or len(medium_pool) < 8 or len(hard_pool) < 4:
        raise NotEnoughQuestionsError(
            f'Insufficient questions after dedup: easy={len(easy_pool)} medium={len(medium_pool)} hard={len(hard_pool)}'
        )

    rng.shuffle(easy_pool)
    rng.shuffle(medium_pool)
    rng.shuffle(hard_pool)

    chosen_easy = easy_pool[:8]
    chosen_medium = medium_pool[:8]
    chosen_hard = hard_pool[:4]

    sequence: list[dict[str, Any]] = []
    ordinal = 1
    for round_num in range(1, 5):
        round_easy = [chosen_easy.pop(), chosen_easy.pop()]
        round_medium = [chosen_medium.pop(), chosen_medium.pop()]
        round_hard = [chosen_hard.pop()]

        # Pick which medium goes in slot 4 (the speed slot).
        speed_q = round_medium.pop()
        other_medium = round_medium[0]

        # Order: easy, easy, medium, speed (medium), hard.
        round_questions = [
            (round_easy[0], 1, False),
            (round_easy[1], 2, False),
            (other_medium, 3, False),
            (speed_q, 4, True),
            (round_hard[0], 5, False),
        ]

        for question, slot, is_speed in round_questions:
            sequence.append({
                'ordinal': ordinal,
                'question_id': question['id'],
                'round': round_num,
                'slot': slot,
                'is_speed': is_speed,
                'difficulty': question['difficulty'],
            })
            ordinal += 1

    return sequence
