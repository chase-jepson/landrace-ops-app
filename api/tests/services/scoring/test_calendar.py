"""Tests for api.services.scoring.calendar (PR 5.5, #254).

The calendar module classifies a report's date relative to the four
canonical cannabis-industry buying peaks (4/20, 7/10, Croptober, Green
Wednesday) and emits a non-prescriptive callout the action plan can
surface above the top-3 list.
"""
from __future__ import annotations

from datetime import date

import pytest

from api.services.scoring.calendar import (
    CALENDAR_PEAKS,
    NEAR_TERM_PEAK_WEEKS,
    calendar_context,
)


def test_april_27_lands_inside_post_420_window() -> None:
    # Arrange: 1 week past 4/20/2026.
    report_date = date(2026, 4, 27)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert 'markdown ladder' in ctx['current_mode']
    assert ctx['next_peak'] is not None
    assert ctx['next_peak']['name'] == '7/10'


def test_june_15_lands_inside_pre_710_window() -> None:
    # Arrange: ~4 weeks pre-7/10/2026, with a long-effort card.
    report_date = date(2026, 6, 15)
    action_cards = [
        {'effort_label': '4-8 weeks', 'title': 'pick up 5 brands'},
    ]

    # Act
    ctx = calendar_context(report_date, action_cards)

    # Assert: pre-7/10 mode + caveat fires.
    assert '7/10' in ctx['current_mode'] or 'oil-day' in ctx['current_mode']
    assert ctx['next_peak']['name'] == '7/10'
    assert ctx['caveat'] is not None
    assert '7/10' in ctx['caveat']


def test_june_15_no_caveat_when_no_long_effort_card() -> None:
    # Arrange: same date but only short-effort cards.
    report_date = date(2026, 6, 15)
    action_cards = [{'effort_label': '1-2 weeks', 'title': 'fix metadata'}]

    # Act
    ctx = calendar_context(report_date, action_cards)

    # Assert: mode still flips but caveat stays silent.
    assert ctx['caveat'] is None


def test_february_1_sits_outside_all_windows() -> None:
    # Arrange: Feb 1 is ~11 weeks pre-4/20 (outside the 8-week 4/20 lead
    # window) and ~10 weeks post Green Wednesday (outside the 2-week
    # Green Wed post-window). Should land in between-peaks mode.
    report_date = date(2026, 2, 1)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert ctx['current_mode'] == (
        'between calendar peaks - standard operating mode'
    )
    assert ctx['next_peak']['name'] == '4/20'


def test_day_before_thanksgiving_2026_is_green_wednesday_pre() -> None:
    # 2026 Thanksgiving is Thursday Nov 26. Green Wednesday = Nov 25.
    # The day BEFORE Green Wednesday (Nov 24) sits squarely inside the
    # 4-week lead window. Nov 25 itself is the peak day so the
    # post-window logic claims it.
    report_date = date(2026, 11, 24)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert 'Green Wednesday' in ctx['current_mode']
    assert ctx['next_peak']['name'] == 'Green Wednesday'


def test_post_window_takes_precedence_over_lead_window() -> None:
    # 4/22/2026: 2 days post 4/20, also 11+ weeks pre-7/10. Should
    # resolve to 4/20 post-mode because that peak is closer.
    report_date = date(2026, 4, 22)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert 'markdown ladder' in ctx['current_mode']


def test_next_peak_weeks_until_is_at_least_one() -> None:
    # Same-day report: the peak is "today" but the helper should never
    # surface a zero-week countdown (rounding to >=1 keeps the UI copy
    # sensible).
    report_date = date(2026, 4, 19)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert ctx['next_peak']['weeks_until'] >= 1


def test_caveat_fires_via_dimension_fallback() -> None:
    # Real action cards from improvements.py do not always carry an
    # explicit effort_label; instead the dimension implies the duration
    # (catalog_breadth = 4-12 weeks, merchandising = 4-8 weeks).
    # The caveat must fire on those dimensions even without a label,
    # otherwise the calendar context never surfaces in production.
    report_date = date(2026, 4, 14)  # 6 days pre-4/20 - inside near-term.
    cards_breadth = [
        {'dimension': 'catalog_breadth', 'title': 'expand SKU count'},
    ]
    cards_merch = [
        {'dimension': 'merchandising', 'title': 'restructure menu boards'},
    ]

    # Act
    ctx_breadth = calendar_context(report_date, cards_breadth)
    ctx_merch = calendar_context(report_date, cards_merch)

    # Assert
    assert ctx_breadth['caveat'] is not None, (
        'catalog_breadth dimension defaults to 4-12 weeks - must fire caveat'
    )
    assert ctx_merch['caveat'] is not None, (
        'merchandising dimension defaults to 4-8 weeks - must fire caveat'
    )


def test_caveat_silent_for_short_effort_dimensions() -> None:
    # Cards on short-effort dimensions (no explicit label) should NOT
    # trip the caveat - their default duration sits inside the
    # commitment window and an operator can absorb the work without
    # rescheduling.
    report_date = date(2026, 4, 14)
    cards = [
        {'dimension': 'pricing_competitiveness', 'title': 'reprice flower'},
        {'dimension': 'metadata_completeness', 'title': 'add brand labels'},
        {'dimension': 'freshness_activity', 'title': 'restart weekly drops'},
    ]

    # Act
    ctx = calendar_context(report_date, cards)

    # Assert
    assert ctx['caveat'] is None


def test_on_exact_peak_day_resolves_to_post_mode() -> None:
    # On 4/20 itself, current_mode flips to the 4/20 post-mode (the
    # post-window logic claims delta_days == 0). next_peak advances to
    # 7/10 by design - the operator already lived the spike and is now
    # in markdown-ladder execution. Documents the intentional behavior
    # so future copy edits do not regress it.
    report_date = date(2026, 4, 20)

    # Act
    ctx = calendar_context(report_date)

    # Assert
    assert 'markdown ladder' in ctx['current_mode']
    # next_peak is the next event after today, not today itself.
    assert ctx['next_peak']['name'] == '7/10'


def test_no_em_dash_in_any_calendar_copy() -> None:
    # Load-bearing em-dash rule: anything emitted to the UI must use
    # plain hyphens, never U+2014 or U+2013.
    for peak in CALENDAR_PEAKS:
        assert '—' not in peak.pre_mode
        assert '–' not in peak.pre_mode
        assert '—' not in peak.post_mode
        assert '–' not in peak.post_mode

    # Sweep one full year of caveats so the runtime copy is checked too.
    long_card = [{'effort_label': '4-8 weeks'}]
    for day_offset in range(0, 365, 7):
        report_date = date(2026, 1, 1)
        scan_date = date.fromordinal(report_date.toordinal() + day_offset)
        ctx = calendar_context(scan_date, long_card)
        assert '—' not in ctx['current_mode']
        assert '–' not in ctx['current_mode']
        if ctx['caveat']:
            assert '—' not in ctx['caveat']
            assert '–' not in ctx['caveat']


@pytest.mark.parametrize('weeks_out', list(range(1, NEAR_TERM_PEAK_WEEKS + 1)))
def test_caveat_only_fires_within_near_term_window(weeks_out: int) -> None:
    # Arrange: pick a date `weeks_out` weeks before 4/20 with a long card.
    report_date = date(2026, 4, 20) - _weeks(weeks_out)
    action_cards = [{'effort_label': '8-12 weeks'}]

    # Act
    ctx = calendar_context(report_date, action_cards)

    # Assert
    assert ctx['caveat'] is not None, (
        f'caveat should fire {weeks_out} weeks before peak'
    )


def test_caveat_silent_beyond_near_term_window() -> None:
    # Arrange: 6 weeks before 4/20 - outside the 4-week caveat window.
    report_date = date(2026, 4, 20) - _weeks(6)
    action_cards = [{'effort_label': '8-12 weeks'}]

    # Act
    ctx = calendar_context(report_date, action_cards)

    # Assert: still inside the 8-week pre-mode window, but caveat silent.
    assert ctx['caveat'] is None


def _weeks(n: int):
    from datetime import timedelta
    return timedelta(weeks=n)


class TestTierAwareCurrentMode:
    """Issue #331: emerging markets must not see post-4/20 markdown copy."""

    def test_emerging_market_swaps_post_420_markdown_for_demand_build(
        self,
    ) -> None:
        # 1 week past 4/20/2026 - inside the post-window.
        ctx = calendar_context(date(2026, 4, 27), market_tier='emerging')
        # The override must replace the directive markdown copy.
        # Override mentions markdown only to NEGATE it ("no inventory
        # bulge... instead of running a markdown ladder").
        assert 'demand still elevated' in ctx['current_mode']
        assert '7/10' in ctx['current_mode']
        assert 'no inventory bulge' in ctx['current_mode']
        assert ctx['tier_adjusted'] is True

    def test_new_market_also_swaps_post_420_markdown(self) -> None:
        ctx = calendar_context(date(2026, 4, 27), market_tier='new')
        assert 'demand still elevated' in ctx['current_mode']
        assert ctx['tier_adjusted'] is True

    def test_saturated_market_keeps_default_markdown_copy(self) -> None:
        ctx = calendar_context(date(2026, 4, 27), market_tier='saturated')
        # Saturated markets ARE the right audience for the markdown copy.
        assert 'markdown ladder' in ctx['current_mode']
        assert ctx['tier_adjusted'] is False

    def test_mature_market_keeps_default_markdown_copy(self) -> None:
        ctx = calendar_context(date(2026, 4, 27), market_tier='mature')
        assert 'markdown ladder' in ctx['current_mode']
        assert ctx['tier_adjusted'] is False

    def test_missing_tier_falls_back_to_legacy_default(self) -> None:
        # Backwards-compat: callers that omit market_tier keep the prior
        # behaviour verbatim.
        ctx = calendar_context(date(2026, 4, 27))
        assert 'markdown ladder' in ctx['current_mode']
        assert ctx.get('tier_adjusted') is False

    def test_pre_window_unaffected_by_tier_override(self) -> None:
        # Pre-7/10 window has no tier override - should be unchanged.
        ctx = calendar_context(date(2026, 6, 15), market_tier='emerging')
        assert ctx['tier_adjusted'] is False
        # And the pre-mode copy is still the oil-day framing.
        assert 'oil-day' in ctx['current_mode'] or '7/10' in ctx['current_mode']
