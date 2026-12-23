"""Cannabis-industry buying-calendar context for the action plan (PR 5.5, #254).

The market-scan Action Plan timestamps each card with effort (1-2 weeks,
4-8 weeks, etc.) but the cards don't reference the cannabis-industry
buying calendar. A May 6 report is 6 weeks past 4/20 (operator should
be in post-event markdown ladder execution, not assortment expansion)
and 2 months from 7/10 (concentrate vendor commitments lock in early
June). An "add 5 brands in 4-8 weeks" card landing inside the 7/10
commitment window is bad timing.

This module surfaces calendar position as a non-prescriptive callout:

  - current_mode: where the operator is relative to the nearest peak
  - next_peak:    soonest upcoming peak by date with weeks-until count
  - caveat:       single-line note when an action card may collide with
                  an upcoming commitment window

The fix is context, NOT a re-ordering of cards. Operators with their
own calendar discipline can ignore this section entirely.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Iterable


# Effort strings the improvements pipeline emits today. Anything matching
# `4-8` or higher in the literal label counts as a "long effort" card
# that risks colliding with a near-term commitment window.
_LONG_EFFORT_LABELS: frozenset[str] = frozenset({
    '4-8 weeks',
    '4-12 weeks',
    '6-8 weeks',
    '8-12 weeks',
    '8+ weeks',
    '2-3 months',
    '3 months',
})

# Dimensions whose default effort label (per
# ``_EFFORT_BY_DIM`` in api/services/scoring/improvements.py) crosses
# the long-effort threshold. Mirrored here rather than imported so this
# module stays cycle-free: improvements.py imports calendar via the
# executor, and adding a back-reference would create a circular import
# at test-import time.
_LONG_EFFORT_DIMENSIONS: frozenset[str] = frozenset({
    'catalog_breadth',      # _EFFORT_BY_DIM -> '4-12 weeks'
    'merchandising',        # _EFFORT_BY_DIM -> '4-8 weeks'
})

# Cards that bump the calendar caveat. Only fires when a near-term peak
# (<= NEAR_TERM_PEAK_WEEKS) is approaching AND at least one action card
# carries a long-effort label.
NEAR_TERM_PEAK_WEEKS: int = 4

# Default mode copy when the report date sits outside every peak's
# lead/post window. Kept generic on purpose - operators want to know
# when the calendar is quiet, not be told what to do.
_BETWEEN_PEAKS_MODE: str = 'between calendar peaks - standard operating mode'


# Issue #331: tier-aware mode overrides. Emerging markets (NJ, NY, etc.)
# have demand > supply, so post-4/20 markdown copy reads as actively
# wrong. Saturated markets (CA, CO, OR) keep the existing markdown
# framing. Map keyed by (peak_name, mode_phase) -> {tier: copy}.
#
# When a tier is missing from the inner dict, the fallback is the peak's
# default pre_mode / post_mode from CALENDAR_PEAKS.
_TIER_MODE_OVERRIDES: dict[tuple[str, str], dict[str, str]] = {
    ('4/20', 'post'): {
        'emerging': (
            'post-4/20 demand still elevated - hold price discipline and '
            'pre-stage 7/10 commitments instead of running a markdown '
            'ladder (no inventory bulge in a supply-constrained market)'
        ),
        'new': (
            'post-4/20 demand still elevated - hold price discipline and '
            'pre-stage 7/10 commitments instead of running a markdown '
            'ladder (no inventory bulge in a supply-constrained market)'
        ),
    },
}


@dataclass(frozen=True)
class CalendarPeak:
    '''A single peak on the cannabis-industry buying calendar.

    `month_day` is either an explicit (month, day) tuple OR the literal
    string ``'thanksgiving_minus_1'`` which gets resolved per-year to the
    Wednesday before the 4th Thursday of November.
    '''
    name: str
    month_day: tuple[int, int] | str
    lead_window_weeks: int
    post_window_weeks: int
    pre_mode: str
    post_mode: str


CALENDAR_PEAKS: tuple[CalendarPeak, ...] = (
    CalendarPeak(
        name='4/20',
        month_day=(4, 20),
        lead_window_weeks=8,
        post_window_weeks=6,
        pre_mode=(
            'inventory-build for 4/20 demand spike (flower, prerolls, '
            'edibles)'
        ),
        # Default post-mode is the saturated/mature-market copy. Issue
        # #331: emerging-tier markets (NJ, NY, etc.) skip the markdown-
        # ladder framing - they have no inventory bulge because supply
        # < demand. The tier override happens in calendar_context().
        post_mode=(
            'post-event markdown ladder, work down the spring inventory '
            'bulge'
        ),
    ),
    CalendarPeak(
        name='7/10',
        month_day=(7, 10),
        lead_window_weeks=6,
        post_window_weeks=4,
        pre_mode=(
            'concentrate vendor commitments lock early June for the 7/10 '
            'oil-day push'
        ),
        post_mode='post-7/10 concentrate sell-through audit and reorder cycle',
    ),
    CalendarPeak(
        name='Croptober',
        month_day=(10, 1),
        lead_window_weeks=6,
        post_window_weeks=8,
        pre_mode=(
            'Croptober flower buying calendar is tight, prioritize anchor '
            'strains over new vendor relationships'
        ),
        post_mode=(
            'fresh-harvest flower flowing in, audit terpene profiles and '
            'rotate stale spring/summer inventory'
        ),
    ),
    CalendarPeak(
        name='Green Wednesday',
        month_day='thanksgiving_minus_1',
        lead_window_weeks=4,
        post_window_weeks=2,
        pre_mode=(
            'pre-Thanksgiving Green Wednesday is the second-largest '
            'cannabis sales day after 4/20, ensure assortment depth on '
            'flower and edibles'
        ),
        post_mode=(
            'post-Green-Wednesday lull, work down holiday inventory before '
            'December gifting season'
        ),
    ),
)


def _thanksgiving(year: int) -> date:
    '''Fourth Thursday of November for ``year``.'''
    november_first = date(year, 11, 1)
    # weekday(): Monday=0 ... Thursday=3 ... Sunday=6.
    first_thursday_offset = (3 - november_first.weekday()) % 7
    first_thursday = november_first + timedelta(days=first_thursday_offset)
    return first_thursday + timedelta(weeks=3)


def _peak_date(peak: CalendarPeak, year: int) -> date:
    '''Resolve a peak's date for a given calendar year.'''
    if isinstance(peak.month_day, tuple):
        month, day = peak.month_day
        return date(year, month, day)
    if peak.month_day == 'thanksgiving_minus_1':
        return _thanksgiving(year) - timedelta(days=1)
    raise ValueError(f'unknown month_day spec: {peak.month_day!r}')


def _candidate_peak_dates(
    report_date: date,
) -> list[tuple[CalendarPeak, date]]:
    '''All peaks across the prior, current, and next year.

    Window matching needs to look across the year boundary - a January
    report can still be inside a Green Wednesday post-window from
    November, and a December report can be inside a 4/20 lead-window
    spanning into the next year.
    '''
    candidates: list[tuple[CalendarPeak, date]] = []
    for offset in (-1, 0, 1):
        year = report_date.year + offset
        for peak in CALENDAR_PEAKS:
            candidates.append((peak, _peak_date(peak, year)))
    return candidates


_MONTH_ABBR: tuple[str, ...] = (
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
)


def _format_date(d: date) -> str:
    '''Render a peak date as ``MMM D, YYYY`` (e.g. ``Jul 10, 2026``).

    Hand-built rather than using ``strftime('%-d')`` so the output is
    identical across Linux, macOS, and Windows. The GNU strip-zero
    directive raises ValueError on non-GNU strftime implementations.
    '''
    return f'{_MONTH_ABBR[d.month - 1]} {d.day}, {d.year}'


def _has_long_effort_card(action_cards: Iterable[dict]) -> bool:
    '''True when at least one card represents long-effort work.

    Cards from ``api/services/scoring/improvements.py`` emit a
    ``dimension`` field on every card and only sometimes carry an
    explicit ``effort_label``. We resolve long-effort in three steps so
    the calendar caveat fires consistently with what the operator
    actually sees on the card itself:

      1. If the card carries an explicit ``effort_label``, match it
         against the canonical long-effort set.
      2. Otherwise fall back to the card's ``dimension`` and check the
         long-effort dimension set (mirrors ``_EFFORT_BY_DIM`` in
         improvements.py).
      3. Unknown shapes are treated as short-effort - the caveat only
         fires when we're confident the work crosses the window.
    '''
    for card in action_cards:
        if not isinstance(card, dict):
            continue
        label = card.get('effort_label')
        if isinstance(label, str) and label in _LONG_EFFORT_LABELS:
            return True
        dimension = card.get('dimension')
        if isinstance(dimension, str) and dimension in _LONG_EFFORT_DIMENSIONS:
            return True
    return False


def calendar_context(
    report_date: date,
    action_cards: Iterable[dict] | None = None,
    *,
    market_tier: str | None = None,
) -> dict:
    '''Return calendar position info for the action plan.

    Args:
        report_date: the day the report runs (typically ``date.today()``
            at pipeline persist time).
        action_cards: full list of action-plan cards. Used only for
            caveat emission - the function never re-orders or filters
            them.
        market_tier: market_context.tier ('saturated' / 'mature' /
            'emerging' / 'new' / 'unknown'). Issue #331: emerging and
            new markets get tier-overridden mode copy where the default
            (e.g. post-4/20 markdown ladder) is actively wrong.

    Returns:
        dict with keys:
          - current_mode: str
          - next_peak: {'name': str, 'date': str, 'weeks_until': int}
          - caveat: str | None
    '''
    candidates = _candidate_peak_dates(report_date)

    def _resolve_mode(peak: CalendarPeak, phase: str) -> str:
        '''Issue #331: pick tier override when present, else peak default.

        ``phase`` is 'pre' or 'post'. Tier overrides keyed by
        (peak.name, phase) in _TIER_MODE_OVERRIDES.
        '''
        default = peak.post_mode if phase == 'post' else peak.pre_mode
        if not market_tier:
            return default
        overrides = _TIER_MODE_OVERRIDES.get((peak.name, phase)) or {}
        return overrides.get(market_tier, default)

    # Resolve current mode by checking every peak's post-window first
    # (operator is closer to a peak they just lived through than to one
    # eight weeks out), then lead-window. The closest match wins so an
    # overlap between adjacent peaks resolves to the nearest event.
    current_mode = _BETWEEN_PEAKS_MODE
    closest_window_days = None
    for peak, peak_date in candidates:
        delta_days = (report_date - peak_date).days
        if delta_days >= 0:
            # Past the peak - check post-window.
            if delta_days <= peak.post_window_weeks * 7:
                if (
                    closest_window_days is None
                    or delta_days < closest_window_days
                ):
                    current_mode = _resolve_mode(peak, 'post')
                    closest_window_days = delta_days
        else:
            # Future peak - check lead-window.
            days_until = -delta_days
            if days_until <= peak.lead_window_weeks * 7:
                if (
                    closest_window_days is None
                    or days_until < closest_window_days
                ):
                    current_mode = _resolve_mode(peak, 'pre')
                    closest_window_days = days_until

    # Next peak: soonest future peak by date. Always exists because
    # _candidate_peak_dates spans next year as well.
    future_peaks = [
        (peak, peak_date)
        for peak, peak_date in candidates
        if peak_date > report_date
    ]
    future_peaks.sort(key=lambda pair: pair[1])
    next_peak_meta: dict = {}
    if future_peaks:
        next_peak, next_peak_date = future_peaks[0]
        weeks_until = max(
            1, (next_peak_date - report_date).days // 7,
        )
        next_peak_meta = {
            'name': next_peak.name,
            'date': _format_date(next_peak_date),
            'weeks_until': weeks_until,
        }

    # Caveat: fires when a peak sits within NEAR_TERM_PEAK_WEEKS AND any
    # action card carries a long-effort label. Copy is non-prescriptive -
    # it surfaces the collision risk without re-sequencing the plan.
    caveat: str | None = None
    cards_list = list(action_cards or [])
    has_long_effort = _has_long_effort_card(cards_list)
    if (
        next_peak_meta
        and has_long_effort
        and next_peak_meta['weeks_until'] <= NEAR_TERM_PEAK_WEEKS
    ):
        caveat = (
            f'Calendar caveat: {next_peak_meta["name"]} sits '
            f'{next_peak_meta["weeks_until"]} week'
            f'{"s" if next_peak_meta["weeks_until"] != 1 else ""} out. '
            'Multi-week actions like brand pickups or assortment '
            'expansion may collide with the commitment window, '
            'consider sliding them to the post-event reorder cycle.'
        )

    # Issue #331: surface whether the resolved current_mode came from a
    # tier override so downstream consumers can render a "tier-aware"
    # indicator or test that emerging markets never get markdown copy.
    tier_adjusted = False
    if market_tier:
        for peak, peak_date in candidates:
            delta_days = (report_date - peak_date).days
            phase = 'post' if delta_days >= 0 else 'pre'
            override = (
                _TIER_MODE_OVERRIDES.get((peak.name, phase)) or {}
            ).get(market_tier)
            if override and override == current_mode:
                tier_adjusted = True
                break

    return {
        'current_mode': current_mode,
        'next_peak': next_peak_meta or None,
        'caveat': caveat,
        'tier_adjusted': tier_adjusted,
    }
