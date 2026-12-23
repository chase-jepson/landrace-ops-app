"""Issue #307: federal-trigger context block.

Reports dated mid-2026 ignored the federal trigger calendar (DOJ
Schedule III, DEA rescheduling hearing, hemp reset, SAFER banking).
The new federal_calendar module surfaces the next 2-3 events on the
Summary tab so Ops Leaders plan against triggers, not the calendar.
Editorial table, not a modeled signal.
"""
from __future__ import annotations

from datetime import date

from api.services.scoring.federal_calendar import (
    _FEDERAL_EVENTS,
    federal_trigger_context,
)


class TestFederalTriggerContext:
    def test_returns_next_three_events_after_today(self) -> None:
        ctx = federal_trigger_context(date(2026, 4, 1))
        assert ctx is not None
        assert len(ctx['events']) == 3
        # Sorted by date ascending - upcoming first.
        dates = [e['date'] for e in ctx['events']]
        assert dates == sorted(dates)

    def test_each_event_has_required_fields(self) -> None:
        ctx = federal_trigger_context(date(2026, 4, 1))
        assert ctx is not None
        for event in ctx['events']:
            assert {'date', 'label', 'why', 'weeks_until'} <= set(event.keys())
            assert isinstance(event['weeks_until'], int)
            assert event['weeks_until'] >= 0
            assert event['date'] >= '2026-04-01'

    def test_weeks_until_uses_today_anchor(self) -> None:
        # April 1 to April 22 = 21 days = 3 weeks.
        ctx = federal_trigger_context(date(2026, 4, 1))
        assert ctx is not None
        first = ctx['events'][0]
        assert first['date'] == '2026-04-22'
        assert first['weeks_until'] == 3

    def test_synthesis_line_present(self) -> None:
        ctx = federal_trigger_context(date(2026, 4, 1))
        assert ctx is not None
        assert ctx['synthesis'] == 'Plan against triggers, not the calendar.'

    def test_returns_none_when_calendar_exhausted(self) -> None:
        # Far-future date past every editorial entry.
        ctx = federal_trigger_context(date(2030, 1, 1))
        assert ctx is None

    def test_horizon_count_is_respected(self) -> None:
        ctx = federal_trigger_context(date(2026, 4, 1), horizon_count=2)
        assert ctx is not None
        assert len(ctx['events']) == 2

    def test_horizon_count_caps_to_available_events(self) -> None:
        # Late in the editorial window only one event is left.
        ctx = federal_trigger_context(date(2026, 11, 1))
        assert ctx is not None
        # SAFER vote at 2026-12-31 is the only one left.
        assert len(ctx['events']) == 1
        assert ctx['events'][0]['date'] == '2026-12-31'

    def test_skips_events_before_today(self) -> None:
        # Past the first two events - only Farm Bill (Sep 30) and SAFER
        # (Dec 31) remain.
        ctx = federal_trigger_context(date(2026, 7, 1))
        assert ctx is not None
        dates = [e['date'] for e in ctx['events']]
        assert '2026-04-22' not in dates
        assert '2026-06-29' not in dates

    def test_event_on_today_still_qualifies(self) -> None:
        """An event whose date is exactly today should still appear.
        Operators reading the report on the trigger date still need to
        see it - the event hasn't passed until the day ends."""
        first_event = _FEDERAL_EVENTS[0]
        as_of = date.fromisoformat(first_event.iso_date)
        ctx = federal_trigger_context(as_of)
        assert ctx is not None
        assert ctx['events'][0]['date'] == first_event.iso_date
        assert ctx['events'][0]['weeks_until'] == 0


# ---------------------------------------------------------------------------
# Issue #332: per-state impact tag + state-local rule context.
# ---------------------------------------------------------------------------


class TestPerStateImpactTag:
    def test_no_state_falls_back_to_default_impact(self) -> None:
        """Legacy callers pass no home_state; every event renders with
        its default_impact tag.
        """
        ctx = federal_trigger_context(date(2026, 4, 1))
        assert ctx is not None
        for event in ctx['events']:
            assert event.get('impact') in {'low', 'medium', 'high'}
        # And the wrapper has no 'state' / 'local' keys when no state.
        assert 'state' not in ctx
        assert 'local' not in ctx

    def test_nj_downweights_farm_bill_hemp_reset(self) -> None:
        """NJ already restricts intoxicating-
        hemp, so the Farm Bill reset is low-impact even when high
        elsewhere.
        """
        ctx = federal_trigger_context(date(2026, 8, 1), home_state='NJ')
        assert ctx is not None
        farm = next(
            e for e in ctx['events']
            if 'Farm Bill' in e['label']
        )
        assert farm['impact'] == 'low'
        assert ctx['state'] == 'NJ'

    def test_co_marks_farm_bill_high_impact(self) -> None:
        """Saturated market with gas-station Delta-8
        competition, Farm Bill matters a lot.
        """
        ctx = federal_trigger_context(date(2026, 8, 1), home_state='CO')
        assert ctx is not None
        farm = next(
            e for e in ctx['events']
            if 'Farm Bill' in e['label']
        )
        assert farm['impact'] == 'high'

    def test_or_marks_farm_bill_high_impact(self) -> None:
        """Saturated-market case."""
        ctx = federal_trigger_context(date(2026, 8, 1), home_state='OR')
        assert ctx is not None
        farm = next(
            e for e in ctx['events']
            if 'Farm Bill' in e['label']
        )
        assert farm['impact'] == 'high'

    def test_dea_hearing_high_impact_in_every_state(self) -> None:
        """DEA hearing is high impact everywhere."""
        for state in ('NJ', 'NY', 'CA', 'CO', 'OR'):
            ctx = federal_trigger_context(date(2026, 6, 1), home_state=state)
            assert ctx is not None
            dea = next(
                (e for e in ctx['events'] if 'DEA' in e['label']),
                None,
            )
            assert dea is not None, f'DEA event missing for {state}'
            assert dea['impact'] == 'high', (
                f'expected DEA high impact in {state}, got {dea["impact"]}'
            )

    def test_safer_high_impact_in_high_tax_states(self) -> None:
        """SAFER + 280E exposure scales with state-tax stack. NY (17%)
        and OR (20%+) are high; NJ (~10%) is medium.
        """
        ctx_ny = federal_trigger_context(date(2026, 11, 1), home_state='NY')
        ctx_nj = federal_trigger_context(date(2026, 11, 1), home_state='NJ')
        assert ctx_ny is not None and ctx_nj is not None
        ny_safer = next(e for e in ctx_ny['events'] if 'SAFER' in e['label'])
        nj_safer = next(e for e in ctx_nj['events'] if 'SAFER' in e['label'])
        assert ny_safer['impact'] == 'high'
        assert nj_safer['impact'] == 'medium'

    def test_state_lowercase_normalizes_to_upper(self) -> None:
        ctx = federal_trigger_context(date(2026, 8, 1), home_state='nj')
        assert ctx is not None
        assert ctx['state'] == 'NJ'


class TestStateLocalRuleContext:
    def test_nj_returns_crc_local_window(self) -> None:
        """a state-local rule-change line appears
        under federal triggers when state_context has a recent state-
        level rule change.
        """
        ctx = federal_trigger_context(date(2026, 4, 1), home_state='NJ')
        assert ctx is not None
        local = ctx.get('local')
        assert local is not None, 'expected NJ CRC local context'
        assert 'CRC' in local['label']
        assert local['date'] == '2026-07-15'
        assert local['weeks_until'] >= 0

    def test_state_with_no_local_window_omits_block(self) -> None:
        """States not in _LOCAL_RULE_CONTEXT just don't get a local
        line - the federal block still renders.
        """
        ctx = federal_trigger_context(date(2026, 4, 1), home_state='VT')
        assert ctx is not None
        assert 'local' not in ctx

    def test_local_window_past_today_drops(self) -> None:
        """A state-local event whose date is already past doesn't
        render - the FE should never see stale local context next to
        fresh federal events.
        """
        # NJ CRC window is 2026-07-15; ask after it passes.
        ctx = federal_trigger_context(date(2026, 8, 1), home_state='NJ')
        assert ctx is not None
        assert 'local' not in ctx
