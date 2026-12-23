"""Regression tests for ``_headline_insights`` rank/cohort denominator.

H6 (#355): the rank string denominator counts the home store PLUS the
cohort, so it is ``cohort_size + 1``. The home cannot be "#9 of 10" when
the 10 cohort members are all competitors and the home is a separate
11th store - the field the home ranks within is cohort + home. These
tests pin ``total == cohort_size + 1``.

History: PR 1.1 (issues #189, #207, ...) previously pinned the
denominator to ``cohort_size`` alone to fix a different "cohort + home
vs cohort-only" disagreement; H6 corrects that to ``cohort_size + 1``
now that the home is understood to be a distinct ranked entrant.
"""
from __future__ import annotations

from api.services.pipeline.executor import _headline_insights
from api.services.scoring.types import CompetitorScore, EngineResult


def _engine_result(home_score: float, competitor_overall_scores: list[float]) -> EngineResult:
    competitor_scores = tuple(
        CompetitorScore(
            dispensary_id=f'comp-{i}',
            overall_score=score,
            dimensions_normalized={},
            product_count=100,
        )
        for i, score in enumerate(competitor_overall_scores)
    )
    return EngineResult(
        rubric_version='2026.5-test',
        dimensions=(),
        normalized={},
        overall_score=home_score,
        competitor_scores=competitor_scores,
    )


def test_rank_insight_denominator_is_cohort_size_plus_home():
    """H6 (#355): cohort_size = 7 competitors, so the home ranks within a
    field of 8 (7 competitors + the home). The headline must read "of 8",
    not "of 7" - the home is a distinct entrant, not one of the 7.
    """
    # Arrange: 7 competitors scored, home beats 5 of them -> rank #2.
    home_score = 80.0
    cohort_summary = {'cohort_size': 7}
    er = _engine_result(home_score, [90.0, 70.0, 65.0, 60.0, 55.0, 50.0, 45.0])

    # Act
    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
    )

    # Assert: the rank insight must say "of 8" (cohort_size + 1).
    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    assert 'of 8' in headline, f'expected "of 8" in headline, got: {headline!r}'
    assert 'of 7' not in headline


def test_rank_insight_top1_uses_cohort_size_plus_home():
    """H6 (#355): when home is #1, the field is still cohort + home, so
    cohort_size = 10 renders "#1 of 11"."""
    home_score = 95.0
    cohort_summary = {'cohort_size': 10}
    er = _engine_result(home_score, [80.0] * 10)  # home beats all 10

    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
    )

    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    assert 'of 11' in headline
    assert 'of 10' not in headline


def test_rank_insight_bottom_quartile_uses_cohort_size_plus_home():
    """Bottom-quartile branch (rank >= total - 2) uses cohort_size + 1.

    H6 (#355): cohort_size = 10, and 9 of the 10 competitors beat the home
    while 1 scores below it (home is NOT below every competitor). So
    better = 9, rank = 10, total = 11. The headline is "#10 of 11" - a
    valid position within the cohort + home field.
    """
    home_score = 30.0
    cohort_summary = {'cohort_size': 10}
    # 9 competitors above home, 1 below -> rank = 10, total = 11.
    er = _engine_result(home_score, [80.0] * 9 + [10.0])
    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
    )

    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    assert 'of 11' in headline
    assert 'of 10' not in headline
    # Rank is valid (rank <= total): home is 10th in an 11-store field.
    assert '#10 of 11' in headline, f'expected "#10 of 11", got: {headline!r}'


def test_rank_insight_prefers_leaderboard_when_engine_dedupes_competitors():
    """#278: when two cohort rows have the same
    menu ID, `engine_result.competitor_scores` keys by slug and
    silently drops one (per_menu dict overwrite).

    The leaderboard built in executor.py is constructed per-competitor
    row and still has all 10 entries. The cover, exec summary, and "At a
    glance" panel all read from this leaderboard via the router's rank
    formula, so the headline insight must agree with the leaderboard
    rather than with engine_result.competitor_scores - otherwise the
    operator sees contradictory ranks on the same page.

    Concrete reproduction: 10 leaderboard rows with 5 scoring above home
    (home=55.0, leaderboard top scores 70 / 65 / 65 / 60 / 58).
    engine_result.competitor_scores has only 9 entries (one dedupe) with
    only 4 above home. The leaderboard-driven path must report "rank #6
    of 10", not "rank #5 of 10".
    """
    home_score = 55.0
    cohort_summary = {'cohort_size': 10}
    # Engine sees 9 competitors (one slug-deduped away), 4 better than home.
    er = _engine_result(home_score, [70.0, 65.0, 60.0, 58.0, 50.0, 49.0, 48.0, 47.0, 40.0])
    # Leaderboard surfaces all 10 - the second 65.0 is the duplicate the
    # engine dropped but the operator still sees as a distinct row.
    leaderboard = [
        {'name': 'A', 'overall_score': 70.0},
        {'name': 'B', 'overall_score': 65.0},
        {'name': 'C', 'overall_score': 65.0},  # the dedupe victim
        {'name': 'D', 'overall_score': 60.0},
        {'name': 'E', 'overall_score': 58.0},
        {'name': 'F', 'overall_score': 50.0},
        {'name': 'G', 'overall_score': 49.0},
        {'name': 'H', 'overall_score': 48.0},
        {'name': 'I', 'overall_score': 47.0},
        {'name': 'J', 'overall_score': 40.0},
    ]

    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
        leaderboard=leaderboard,
    )

    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    # Leaderboard-driven: 5 better than home -> rank #6. H6 (#355):
    # denominator is cohort_size + 1 = 11.
    assert '#6 of 11' in headline, (
        f'expected #6 of 11 (leaderboard) not #5 of 11 (engine), '
        f'got: {headline!r}'
    )


def test_rank_insight_rewords_when_home_below_every_competitor():
    """#281: cohort_size is the
    competitor count, but rank computes 1 + #competitors better than
    home. When every competitor beats home, rank = cohort_size + 1
    and naive interpolation produces 'rank #10 of 9' - which reads
    as a math error to the operator.

    The bottom-quartile branch must reword to a position-statement
    instead of printing the impossible string.
    """
    home_score = 30.0
    cohort_summary = {'cohort_size': 9}
    # 9 competitors, all above home -> rank = 10, total = 9.
    er = _engine_result(home_score, [80.0] * 9)
    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
    )

    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    # Must not show the impossible "#10 of 9" combo.
    assert '#10 of 9' not in headline
    assert '#10' not in headline
    # The denominator (9) is still allowed - the wording just reframes
    # rank as "below all 9" instead of "#10 of 9".
    assert '9' in headline
    # Should reword to acknowledge home is below every competitor.
    assert 'below every' in headline.lower() or 'below all' in headline.lower()


def test_rank_insight_falls_back_to_competitor_count_when_cohort_size_missing():
    """H6 (#355): if cohort_summary lacks cohort_size, fall back to
    len(competitor_scores) for the cohort count, then add the home (+1).
    3 competitors -> field of 4.
    """
    home_score = 80.0
    er = _engine_result(home_score, [70.0, 60.0, 50.0])  # 3 competitors

    insights = _headline_insights(
        home_summary={},
        cohort_summary={},  # no cohort_size key
        engine_result=er,
    )

    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    # Fallback: len(competitor_scores) = 3 competitors + home = 4.
    assert 'of 4' in headline
    assert 'of 3' not in headline


def test_rank_insight_denominator_equals_cohort_size_plus_one():
    """H6 (#355): pin the denominator == cohort_size + 1 invariant directly.

    A 10-competitor cohort means the home ranks
    within an 11-store field. The string must end in "of 11", never "of 10".
    """
    home_score = 46.0
    cohort_summary = {'cohort_size': 10}
    # 8 competitors above home, 2 below -> rank #9 within the 11-store field.
    er = _engine_result(
        home_score,
        [80.0, 75.0, 70.0, 65.0, 60.0, 55.0, 52.0, 50.0, 40.0, 30.0],
    )
    insights = _headline_insights(
        home_summary={},
        cohort_summary=cohort_summary,
        engine_result=er,
    )
    rank_insights = [i for i in insights if i['kind'] == 'rank']
    assert len(rank_insights) == 1
    headline = rank_insights[0]['headline']
    # cohort_size + 1 == 11. The old off-by-one produced "#9 of 10".
    assert 'of 11' in headline, f'expected "of 11", got: {headline!r}'
    assert 'of 10' not in headline
    assert '#9 of 11' in headline, f'expected "#9 of 11", got: {headline!r}'


# ---------------------------------------------------------------------------
# PR 1.4 (#248): pricing_under headline must condition the "margin opportunity"
# claim on a sell-through precondition. Pricing below cohort is only a margin
# opportunity if velocity is healthy - the headline cannot assert it as a fact.
# ---------------------------------------------------------------------------


def test_pricing_under_headline_includes_sellthrough_precondition():
    """#248: don't assert 'margin opportunity' without the precondition.

    The original copy said "Below market in N of M categories - margin
    opportunity", which presents the conclusion as fact. The reframe must
    flag sell-through as a gating precondition before treating the gap as
    leftover margin.
    """
    er = _engine_result(80.0, [85.0, 82.0])
    home_summary = {
        'price_index': {
            'flower': {'index': 80},
            'vape': {'index': 85},
            'edible': {'index': 88},
            'concentrate': {'index': 95},
        }
    }
    insights = _headline_insights(
        home_summary=home_summary,
        cohort_summary={'cohort_size': 5},
        engine_result=er,
    )

    pricing = [i for i in insights if i['kind'] == 'pricing_under']
    assert len(pricing) == 1, (
        f'expected one pricing_under insight, got: {pricing!r}'
    )
    headline = pricing[0]['headline'].lower()
    detail = pricing[0]['detail'].lower()

    # Headline must reference the precondition.
    assert (
        'sell-through' in headline
        or 'check sell-through' in headline
        or 'before treating as margin opportunity' in headline
    ), (
        f'headline does not condition the margin claim on sell-through: '
        f'{pricing[0]["headline"]!r}'
    )
    # Detail must acknowledge the value-position-chassis possibility (#178).
    assert 'value-position chassis' in detail or 'brand promise' in detail, (
        f'detail missing positioning-chassis acknowledgement: '
        f'{pricing[0]["detail"]!r}'
    )
