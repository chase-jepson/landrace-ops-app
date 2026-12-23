"""Issues #305 / #306 / #308 / #312: state-resolved regulatory copy.

Regression tests that lock in:
  - the regulator-phrase rendering used in compliance / COA action cards
  - the Summary-tab state-context block
  - state-resolved anchor brand filtering
  - the adult-use gate used by the 280E caveat

Without these, the report falls back to the legacy "NJ Group B / NY OCM"
template that ships regardless of the home store's actual state - the
bug that motivated #305.
"""
from __future__ import annotations

from api.services.scoring.state_context import (
    ANCHOR_BRANDS_BY_STATE,
    STATE_CONTEXT,
    STATE_REGULATORS,
    anchor_brands_for,
    is_adult_use,
    regulator_for,
    regulator_phrase,
    state_context_for,
)


class TestRegulatorPhrase:
    def test_oregon_renders_olcc(self):
        phrase = regulator_phrase('OR')
        assert 'OLCC' in phrase
        assert 'OAR 845-025' in phrase

    def test_new_jersey_renders_crc(self):
        phrase = regulator_phrase('NJ')
        assert 'NJ CRC' in phrase
        assert 'NJ Group B' in phrase

    def test_new_york_renders_ocm(self):
        phrase = regulator_phrase('NY')
        assert 'NY OCM' in phrase
        assert 'NY Cannabis Law' in phrase

    def test_unknown_state_falls_back(self):
        assert regulator_phrase('ZZ') == 'your state regulator'

    def test_empty_state_falls_back(self):
        assert regulator_phrase(None) == 'your state regulator'
        assert regulator_phrase('') == 'your state regulator'

    def test_lowercase_state_normalizes(self):
        assert 'OLCC' in regulator_phrase('or')

    def test_whitespace_state_normalizes(self):
        assert 'OLCC' in regulator_phrase('  OR  ')


class TestRegulatorFor:
    def test_returns_dict_for_known_state(self):
        reg = regulator_for('CA')
        assert reg is not None
        assert reg['name'] == 'DCC + Prop 65'
        assert 'CCR' in reg['rule_cite']

    def test_returns_none_for_unknown(self):
        assert regulator_for('ZZ') is None
        assert regulator_for(None) is None


class TestStateContextBlock:
    def test_oregon_has_summary_block(self):
        ctx = state_context_for('OR')
        assert ctx is not None
        assert ctx['regulator']['name'] == 'OLCC'
        assert ctx['track_and_trace'] == 'METRC'
        assert ctx['tax_stack']
        assert ctx['label_pattern']
        assert ctx['last_major_rule_change']

    def test_unknown_state_returns_none(self):
        assert state_context_for('ZZ') is None
        assert state_context_for(None) is None

    def test_every_summary_block_references_real_regulator(self):
        for state, ctx in STATE_CONTEXT.items():
            assert ctx['regulator'] == STATE_REGULATORS[state], (
                f'{state} Summary block must mirror STATE_REGULATORS'
            )


class TestAnchorBrandsResolution:
    def test_oregon_rosin_returns_in_state_brands(self):
        # No cohort filter: should return the full OR-state list.
        picks = anchor_brands_for('OR', format_key='rosin')
        assert 'MFNW' in picks
        assert '710 LABS' not in picks, 'OR list must not leak CA-only brand'

    def test_california_rosin_keeps_710_labs(self):
        picks = anchor_brands_for('CA', format_key='rosin')
        assert '710 LABS' in picks

    def test_cohort_filter_drops_non_local_picks(self):
        # The NJ list has three brands. If only one of them is in the
        # cohort menus, only that one should come back.
        picks = anchor_brands_for(
            'NJ',
            format_key='flower_premium',
            in_cohort={'RYTHM'},
        )
        assert picks == ['RYTHM']

    def test_cohort_filter_normalizes_case_and_whitespace(self):
        picks = anchor_brands_for(
            'NJ',
            format_key='flower_premium',
            in_cohort={'  rythm  '},
        )
        assert picks == ['RYTHM']

    def test_unknown_state_returns_empty(self):
        assert anchor_brands_for('ZZ', format_key='rosin') == []

    def test_unknown_format_returns_empty(self):
        assert anchor_brands_for('CA', format_key='nonsense_format') == []

    def test_ca_rosin_excludes_wellness_brands(self):
        # M5: rosin/live-rosin anchors must be genuine concentrate
        # producers. Tincture/topical/wellness brands (Papa & Barkley,
        # Yummi Karma) must never appear in a rosin bucket - a CA
        # operator spots the mismatch instantly.
        for fmt in ('rosin', 'live rosin'):
            picks = anchor_brands_for('CA', format_key=fmt)
            assert 'Papa & Barkley' not in picks, (
                f'{fmt} bucket leaked a topical/tincture brand'
            )
            assert 'Yummi Karma' not in picks, (
                f'{fmt} bucket leaked a wellness brand'
            )

    def test_ca_rosin_keeps_real_concentrate_producer(self):
        picks = anchor_brands_for('CA', format_key='rosin')
        assert '710 LABS' in picks

    def test_no_rosin_bucket_contains_wellness_brands(self):
        # Guard every state's rosin-family buckets, not just CA.
        wellness = {'papa & barkley', 'yummi karma'}
        for state, by_format in ANCHOR_BRANDS_BY_STATE.items():
            for fmt, brands in by_format.items():
                if 'rosin' not in fmt:
                    continue
                leaked = {b.strip().lower() for b in brands} & wellness
                assert not leaked, (
                    f'{state} {fmt} bucket contains wellness brand(s): {leaked}'
                )

    def test_every_anchor_state_resolves_to_real_regulator(self):
        # Each state with anchor brands should also have a regulator
        # defined - otherwise the report panel can't render the
        # parenthetical regulator phrase next to the anchor list.
        for state in ANCHOR_BRANDS_BY_STATE:
            assert state in STATE_REGULATORS, (
                f'{state} has anchor brands but no regulator entry'
            )


class TestAdultUseGate:
    def test_rec_states_return_true(self):
        for state in ('CA', 'CO', 'OR', 'NJ', 'NY', 'MI', 'MA', 'IL'):
            assert is_adult_use(state), f'{state} should be adult-use'

    def test_medical_only_states_return_false(self):
        # 280E caveat should be skipped for these - they're medical-only
        # markets at the time of writing.
        for state in ('PA', 'FL', 'TX', 'GA'):
            assert not is_adult_use(state), (
                f'{state} should not be flagged adult-use'
            )

    def test_missing_state_returns_false(self):
        assert not is_adult_use(None)
        assert not is_adult_use('')

    def test_lowercase_input_normalizes(self):
        assert is_adult_use('or')
