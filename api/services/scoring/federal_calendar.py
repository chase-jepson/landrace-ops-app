"""Federal-trigger calendar context for the market scan Summary tab (issue #307).

Reports dated mid-2026 ignore the active federal trigger calendar
(DOJ Schedule III rulemaking, DEA full-rescheduling hearings, hemp
reset, SAFER/banking bill votes). Ops Leaders plan against trigger
events, not the calendar. The buying-calendar block already anchors a
report to 4/20 / 7/10 / Croptober; this module adds the equivalent
anchor for federal events.

Editorial table, NOT a modeled signal. The list of upcoming events lives
in ``_FEDERAL_EVENTS`` and ships with the codebase - someone updates the
constant when the calendar shifts. Surfaces the next 2-3 events with
dates and a one-line synthesis ("Plan against triggers, not the
calendar.") on the Summary tab.

Issue #332: each event now carries a per-state impact weight. Farm Bill
hemp-Delta reset matters far more in saturated markets (CO / OR) where
gas-station Delta-8 is a real competitor than in NY / NJ where
intoxicating-hemp is already restricted. SAFER / 280E exposure varies by
state-tax stack. DOJ Schedule III matters everywhere but proportional to
current 280E burden.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Any

# Issue #332: per-event impact tag. Drives the FE badge next to the
# event date so a NJ operator doesn't read 'Farm Bill hemp reset' as
# load-bearing when the state already restricts intoxicating-hemp.
Impact = str  # 'low' | 'medium' | 'high'


@dataclass(frozen=True)
class _FederalEvent:
    """Editorial calendar entry. Lives in module-level data, not a DB."""
    iso_date: str  # ISO-8601 YYYY-MM-DD
    label: str     # Short headline, lowercase verb if possible
    why: str       # One-line "why operators should care"
    # Issue #332: per-state overrides, plus a fallback. State key is the
    # uppercase two-letter postal code. Default applies when the
    # operator's state isn't in the override table.
    default_impact: Impact = 'medium'
    state_overrides: dict[str, Impact] = field(default_factory=dict)


# Federal trigger events on the cannabis-industry horizon. Editorial -
# someone updates this list as events shift. Ordered chronologically;
# the surface function picks the next N events whose date >= the report
# date. Keep entries terse - the operator already knows the rough policy
# arc, they need the date.
_FEDERAL_EVENTS: tuple[_FederalEvent, ...] = (
    _FederalEvent(
        iso_date='2026-04-22',
        label='DOJ Schedule III rulemaking deadline',
        why=(
            'Final-rule publication window for the rescheduling rule. '
            'Pricing teams should plan for COGS shifts on lab and '
            'compliance lines if the rule lands.'
        ),
        # Schedule III rulemaking is high everywhere - the 280E cliff
        # touches every operator. Highest in high-tax-stack states.
        default_impact='high',
        state_overrides={},
    ),
    _FederalEvent(
        iso_date='2026-06-29',
        label='DEA full-rescheduling hearing',
        why=(
            'Final administrative hearing before potential rescheduling. '
            'Outcome shapes federal banking access and 280E posture.'
        ),
        # Same as Schedule III - high everywhere, no per-state nuance.
        default_impact='high',
        state_overrides={},
    ),
    _FederalEvent(
        iso_date='2026-09-30',
        label='Farm Bill hemp-Delta reset deadline',
        why=(
            'Closes the 2018 Farm Bill hemp loophole that enabled '
            'hemp-derived intoxicants. Competitive pressure from gas-'
            'station Delta-8/9/HHC drops materially when this lands.'
        ),
        # High in saturated markets where gas-station Delta-8/9/HHC is a
        # real competitor (CA / CO / OR). Low in states that already
        # restrict intoxicating-hemp (NY / NJ / CT / MA). Medium
        # elsewhere as the default.
        default_impact='medium',
        state_overrides={
            'CA': 'high',
            'CO': 'high',
            'OR': 'high',
            'WA': 'high',
            'OK': 'high',
            'MI': 'high',
            'NY': 'low',
            'NJ': 'low',
            'CT': 'low',
            'MA': 'low',
            'VT': 'low',
            'MD': 'low',
        },
    ),
    _FederalEvent(
        iso_date='2026-12-31',
        label='SAFER Banking floor-vote window',
        why=(
            'Reconciliation-adjacent banking bill window. Vote outcomes '
            'shape cash-handling, insurance, and capital costs into 2027.'
        ),
        # SAFER + 280E exposure scales with state-tax stack. NY (17%+ ),
        # OR (20%+), CA (post-tax-stack), IL (high excise) carry the
        # heaviest cash-handling pain so a banking thaw moves the most
        # margin there. NJ (~10%) + emerging states with lighter stacks
        # benefit but less acutely.
        default_impact='medium',
        state_overrides={
            'NY': 'high',
            'OR': 'high',
            'CA': 'high',
            'IL': 'high',
            'WA': 'high',
            'NJ': 'medium',
            'CO': 'medium',
            'MA': 'medium',
            'MI': 'medium',
        },
    ),
)


# Issue #332: state-local rule-change context. When a state has a
# named regulatory window inside the report horizon, surface it under
# the federal triggers so the operator sees the regional layer they
# actually operate inside. Keyed by uppercase state code; each entry
# is a tuple (iso_date, label, why). Editorial - someone updates the
# table as state events shift. Empty for states without a known
# imminent rule change so the FE just hides the line.
_LOCAL_RULE_CONTEXT: dict[str, tuple[str, str, str]] = {
    'NJ': (
        '2026-07-15',
        'CRC public-comment window opens',
        (
            'NJ Cannabis Regulatory Commission accepts rule changes on '
            'license-class boundaries, Tier-1 staffing, and home-grow. '
            'Comment now or carry the rule into 2027.'
        ),
    ),
    'NY': (
        '2026-08-31',
        'OCM Tier-2 retail ruling expected',
        (
            'Office of Cannabis Management ruling on the Tier-2 retail '
            'license class. Outcome shapes CAURD overlap, social-equity '
            'license stacking, and Tier-2 build-out timing.'
        ),
    ),
    'CA': (
        '2026-09-15',
        'DCC Tier-2 cultivation cap review',
        (
            'Department of Cannabis Control review of the Tier-2 '
            'cultivation cap. Decision shapes wholesale flower supply '
            'and the saturated-market floor through Q4.'
        ),
    ),
    'CO': (
        '2026-10-01',
        'MED 2.0 license-stacking review',
        (
            'Marijuana Enforcement Division review of vertical-integration '
            'license-stacking. Outcome shapes MSO consolidation pressure '
            'on independent stores.'
        ),
    ),
    'OR': (
        '2026-08-15',
        'OLCC inventory-control workshop',
        (
            'Oregon Liquor and Cannabis Commission workshop on Metrc '
            'data quality and inventory-control thresholds. Audit risk '
            'rises if rules tighten before Q4.'
        ),
    ),
    'IL': (
        '2026-09-01',
        'IDFPR equity license sunset review',
        (
            'Illinois Department of Financial and Professional Regulation '
            'review of equity-license deadlines. Outcome shapes Tier-2 '
            'social-equity license activation and conditional license '
            'extensions.'
        ),
    ),
    'MI': (
        '2026-07-31',
        'CRA stamp-tax compliance audit window',
        (
            'Cannabis Regulatory Agency audit window for stamp-tax '
            'compliance. Adjacent-market (OH, IN) tourism risk if '
            'rules tighten.'
        ),
    ),
    'MA': (
        '2026-08-15',
        'CCC social-consumption license rollout',
        (
            'Cannabis Control Commission rollout window for social-'
            'consumption (cafe / lounge) licenses. Adjacent revenue '
            'opportunity for stores within tourism corridors.'
        ),
    ),
}


def federal_trigger_context(
    today: date,
    *,
    horizon_count: int = 3,
    home_state: str | None = None,
) -> dict[str, Any] | None:
    """Return the next ``horizon_count`` federal events on or after
    ``today`` as a Summary-tab block. Returns None when no upcoming
    events are on file (calendar exhausted - someone needs to refresh
    ``_FEDERAL_EVENTS``).

    Issue #332: each event carries a per-state impact tag
    ('low' / 'medium' / 'high') so the FE can render a badge next to
    the date. ``home_state`` is the operator's two-letter postal code
    when known; ``None`` falls back to the event's default_impact.
    Additionally, when the home_state has a known local rule-context
    item in ``_LOCAL_RULE_CONTEXT`` we surface it under ``local`` so
    the block isn't purely federal.

    Shape::

        {
            'events': [
                {
                    'date': '2026-06-29',
                    'label': 'DEA full-rescheduling hearing',
                    'why': '...',
                    'weeks_until': 7,
                    'impact': 'high',
                },
                ...
            ],
            'local': {  # absent when no state-local event applies
                'date': '2026-07-15',
                'label': 'CRC public-comment window opens',
                'why': '...',
                'weeks_until': 9,
            },
            'state': 'NJ',  # absent when home_state is None
            'synthesis': 'Plan against triggers, not the calendar.',
        }

    Plumbed into the report payload as ``federal_trigger_context``. The
    FE renders it under the existing ``market_context`` block on Summary.
    """
    upcoming = [e for e in _FEDERAL_EVENTS if _iso_to_date(e.iso_date) >= today]
    if not upcoming:
        return None
    horizon = upcoming[:max(1, horizon_count)]
    state_key = home_state.upper() if home_state else None
    payload: dict[str, Any] = {
        'events': [
            {
                'date': e.iso_date,
                'label': e.label,
                'why': e.why,
                'weeks_until': _weeks_until(today, _iso_to_date(e.iso_date)),
                'impact': _impact_for_state(e, state_key),
            }
            for e in horizon
        ],
        'synthesis': 'Plan against triggers, not the calendar.',
    }
    if state_key:
        payload['state'] = state_key
        local = _local_rule_context_for_state(today, state_key)
        if local is not None:
            payload['local'] = local
    return payload


def _impact_for_state(event: _FederalEvent, state_key: str | None) -> Impact:
    """Issue #332: resolve the per-state impact for an event. State
    overrides win when present; otherwise the event's default_impact
    applies. ``state_key`` is uppercase two-letter postal code or None.
    """
    if state_key and state_key in event.state_overrides:
        return event.state_overrides[state_key]
    return event.default_impact


def _local_rule_context_for_state(
    today: date,
    state_key: str,
) -> dict[str, Any] | None:
    """Issue #332: return the local rule-context block for a state, or
    None when there isn't one in the horizon. Events in the past drop
    out so the block doesn't render stale state-level events alongside
    fresh federal ones.
    """
    entry = _LOCAL_RULE_CONTEXT.get(state_key)
    if entry is None:
        return None
    iso, label, why = entry
    target = _iso_to_date(iso)
    if target < today:
        return None
    return {
        'date': iso,
        'label': label,
        'why': why,
        'weeks_until': _weeks_until(today, target),
    }


def _iso_to_date(iso: str) -> date:
    """ISO-8601 -> ``date``. Module-level so the surface can be tested
    without monkeypatching ``datetime``.
    """
    return date.fromisoformat(iso)


def _weeks_until(today: date, target: date) -> int:
    """Whole-week count between today and target. Always >=0 - call
    sites only invoke this on events at or after today.
    """
    delta_days = (target - today).days
    return max(0, delta_days // 7)
