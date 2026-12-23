"""State-resolved context for the Market Scan paid report.

Issues #305 / #306 / #312: every action card and Summary panel that
references "NJ Group B / NY OCM" or generic anchor brands like
"710 LABS / NASHA" was reading the same hardcoded parenthetical
regardless of the home store's actual state. A Portland OR operator
got New Jersey labeling references; a Denver CO operator got the same.
The report read like a template never finished.

This module is the single source of truth for state-resolved copy:
  - STATE_REGULATORS:  primary regulator + rule cite per state
  - STATE_CONTEXT:     5-field block for the Summary tab "State context"
                       (regulator, label pattern, track-and-trace,
                        local tax stack, last major rule change date)
  - ANCHOR_BRANDS_BY_STATE: per-format anchor candidates that
                            demonstrably ship in-state

Callers look up by the home store's two-letter postal code. Empty /
unknown state returns the conservative fallback (the previous generic
parenthetical) so legacy reports still render.
"""
from __future__ import annotations

from typing import TypedDict


class StateRegulator(TypedDict):
    name: str          # e.g. "OLCC"
    rule_cite: str     # e.g. "OAR 845-025"


class StateContext(TypedDict):
    regulator: StateRegulator
    label_pattern: str        # e.g. "Universal cannabis symbol + THC mg per serving"
    track_and_trace: str      # e.g. "METRC"
    tax_stack: str            # e.g. "17% state excise + 3% local"
    last_major_rule_change: str  # e.g. "2025-09-01"


# Primary regulator + rule cite per state. Used in compliance / COA
# action cards that previously rendered "NJ Group B / NY OCM" as a
# generic placeholder.
STATE_REGULATORS: dict[str, StateRegulator] = {
    'AK': {'name': 'AMCO', 'rule_cite': '3 AAC 306'},
    'AZ': {'name': 'ADHS', 'rule_cite': 'A.R.S. Title 36 Ch. 28.2'},
    'CA': {'name': 'DCC + Prop 65', 'rule_cite': 'CCR Title 4 Div 19'},
    'CO': {'name': 'MED + CDPHE', 'rule_cite': 'CCR 212-3 + Rule R 712'},
    'CT': {'name': 'DCP', 'rule_cite': 'CT Reg of State Agencies 21a-408'},
    'DE': {'name': 'DHSS OMM', 'rule_cite': '16 Del.C. Ch. 49A'},
    'FL': {'name': 'OMMU', 'rule_cite': 'F.S. 381.986'},
    'IL': {'name': 'IDFPR', 'rule_cite': '410 ILCS 705'},
    'MA': {'name': 'CCC', 'rule_cite': '935 CMR 500'},
    'MD': {'name': 'MMCC', 'rule_cite': 'COMAR 10.62'},
    'ME': {'name': 'OCP', 'rule_cite': '18-691 CMR Ch. 1'},
    'MI': {'name': 'CRA', 'rule_cite': 'MCL 333.27951'},
    'MN': {'name': 'OCM', 'rule_cite': 'Minn. Stat. 342'},
    'MO': {'name': 'DHSS', 'rule_cite': 'Mo. Const. Art. XIV'},
    'MT': {'name': 'DOR', 'rule_cite': 'ARM 42.39'},
    'NV': {'name': 'CCB', 'rule_cite': 'NCCR'},
    'NJ': {'name': 'NJ CRC', 'rule_cite': 'NJ Group B'},
    'NM': {'name': 'CCD', 'rule_cite': 'NMAC 16.8'},
    'NY': {'name': 'NY OCM', 'rule_cite': 'NY Cannabis Law'},
    'OH': {'name': 'DCC', 'rule_cite': 'ORC 3796'},
    'OK': {'name': 'OMMA', 'rule_cite': 'OAC 442'},
    'OR': {'name': 'OLCC', 'rule_cite': 'OAR 845-025 + OAR 333-007'},
    'PA': {'name': 'DOH MMP', 'rule_cite': '28 Pa Code Ch. 1141'},
    'RI': {'name': 'DBR', 'rule_cite': 'R.I. Gen. Laws 21-28.11'},
    'VA': {'name': 'CCA', 'rule_cite': 'Va. Code 4.1-1600'},
    'VT': {'name': 'CCB', 'rule_cite': '7 V.S.A. Ch. 33'},
    'WA': {'name': 'WSLCB', 'rule_cite': 'WAC 314-55'},
}


# Five-field Summary-tab "State context" block (issue #306).
STATE_CONTEXT: dict[str, StateContext] = {
    'CA': {
        'regulator': STATE_REGULATORS['CA'],
        'label_pattern': 'Universal cannabis symbol + Prop 65 + per-serving mg',
        'track_and_trace': 'METRC',
        'tax_stack': '15% state excise + local sales (varies 0-10%)',
        'last_major_rule_change': '2024-07-01',
    },
    'CO': {
        'regulator': STATE_REGULATORS['CO'],
        'label_pattern': 'CDPHE symbol + THC mg + universal symbol',
        'track_and_trace': 'METRC',
        'tax_stack': '15% state excise + 15% special sales + 2.9% state sales',
        'last_major_rule_change': '2025-01-01',
    },
    'OR': {
        'regulator': STATE_REGULATORS['OR'],
        'label_pattern': 'OLCC universal symbol + THC mg + child-resistant',
        'track_and_trace': 'METRC',
        'tax_stack': '17% state + 3% local optional',
        'last_major_rule_change': '2025-04-01',
    },
    'NJ': {
        'regulator': STATE_REGULATORS['NJ'],
        'label_pattern': 'NJ Group B universal symbol + COA URL + batch ID',
        'track_and_trace': 'METRC',
        'tax_stack': '6.625% sales + 0-2% transfer + local 2%',
        'last_major_rule_change': '2025-06-01',
    },
    'NY': {
        'regulator': STATE_REGULATORS['NY'],
        'label_pattern': 'OCM universal symbol + THC mg + warning text',
        'track_and_trace': 'BioTrack',
        'tax_stack': '9% state excise + 4% local + 4% sales',
        'last_major_rule_change': '2025-03-01',
    },
    'MI': {
        'regulator': STATE_REGULATORS['MI'],
        'label_pattern': 'CRA universal symbol + THC mg + COA-linked QR',
        'track_and_trace': 'METRC',
        'tax_stack': '10% excise + 6% sales',
        'last_major_rule_change': '2024-10-01',
    },
    'MA': {
        'regulator': STATE_REGULATORS['MA'],
        'label_pattern': 'CCC universal symbol + per-serving mg + 5-day shelf life',
        'track_and_trace': 'METRC',
        'tax_stack': '10.75% excise + 6.25% sales + local 3%',
        'last_major_rule_change': '2024-06-01',
    },
    'IL': {
        'regulator': STATE_REGULATORS['IL'],
        'label_pattern': 'IDFPR universal symbol + THC mg + 6mo expiry',
        'track_and_trace': 'BioTrack',
        'tax_stack': '10-25% potency-based excise + 6.25% sales',
        'last_major_rule_change': '2024-12-01',
    },
}


# Per-format anchor brand candidates that demonstrably operate in
# the given state (issue #312). Filter against the home store's
# state + the brands that actually appeared in the cohort menus
# before recommending.
ANCHOR_BRANDS_BY_STATE: dict[str, dict[str, list[str]]] = {
    'CA': {
        'rosin': ['710 LABS', 'NASHA'],
        'hash': ['Foreigner Hash', "Frenchy Cannoli"],
        'flower_premium': ['Connected', 'Alien Labs', 'Jungle Boys'],
        'vape_premium': ['Stiiizy', 'Raw Garden', 'Cresco'],
    },
    'OR': {
        'rosin': ['MFNW', 'Pruf Cultivar', 'Decibel Farms'],
        'hash': ['NW Kind', 'Funky Munk'],
        'flower_premium': ['Pruf Cultivar', 'Decibel Farms', 'Drip Industries'],
        'vape_premium': ['Echo', 'Bobsled', 'Willamette Valley Alchemy'],
    },
    'CO': {
        'rosin': ['710 LABS', 'Lazercat'],
        'hash': ['Lifted', 'Heady Harvest'],
        'flower_premium': ['Cresco', 'Cookies', 'Verano'],
        'vape_premium': ['O.pen', 'Stiiizy', 'AiroPro'],
    },
    'NJ': {
        'flower_premium': ['Curaleaf Select', 'RYTHM', 'Botanist'],
        'vape_premium': ['Cresco', 'GTI', 'Verano'],
    },
    'NY': {
        'flower_premium': ['Verano', 'Curaleaf', 'Acreage'],
        'vape_premium': ['Stiiizy', 'Verano', 'Curaleaf'],
    },
    'MI': {
        'flower_premium': ['Lume', 'House of Dank', 'Pleasantrees'],
        'vape_premium': ['Cresco', 'Verano', 'Stiiizy'],
    },
    'MA': {
        'flower_premium': ['Berkshire Roots', 'INSA', 'Theory Wellness'],
        'vape_premium': ['Cresco', 'Verano', 'Theory Wellness'],
    },
    'IL': {
        'flower_premium': ['RYTHM', 'Cresco', 'Curaleaf'],
        'vape_premium': ['Cresco', 'Verano', 'Curaleaf'],
    },
}


# Recreational adult-use states. Used by the 280E cash-margin caveat
# (issue #308) to gate the warning to rec markets only - medical-only
# operators in PA / MD / DE / etc. don't face 280E the same way.
ADULT_USE_STATES: frozenset[str] = frozenset({
    'AK', 'AZ', 'CA', 'CO', 'CT', 'DE', 'IL', 'MA', 'MD', 'ME', 'MI',
    'MN', 'MO', 'MT', 'NV', 'NJ', 'NM', 'NY', 'OH', 'OR', 'RI', 'VA',
    'VT', 'WA',
})


def regulator_for(state: str | None) -> StateRegulator | None:
    """Return the regulator block for a state code; None when unknown."""
    if not state:
        return None
    return STATE_REGULATORS.get(state.strip().upper())


def regulator_phrase(state: str | None) -> str:
    """Render the regulator inline phrase for action card copy.

    Returns "NJ CRC (NJ Group B)" for NJ, falls back to "your state
    regulator" when unknown so the copy doesn't read like a template.
    """
    reg = regulator_for(state)
    if not reg:
        return 'your state regulator'
    return f'{reg["name"]} ({reg["rule_cite"]})'


def state_context_for(state: str | None) -> StateContext | None:
    """Return the Summary state-context block; None when no entry exists."""
    if not state:
        return None
    return STATE_CONTEXT.get(state.strip().upper())


def anchor_brands_for(
    state: str | None,
    *,
    format_key: str,
    in_cohort: set[str] | None = None,
) -> list[str]:
    """Return state-resolved anchor brand candidates for a format.

    When `in_cohort` is provided, the candidate list is filtered to
    brands that demonstrably appear in the cohort menus so we don't
    recommend a brand that doesn't ship in-state.
    """
    if not state:
        return []
    by_format = ANCHOR_BRANDS_BY_STATE.get(state.strip().upper(), {})
    candidates = by_format.get(format_key, [])
    if in_cohort is None:
        return list(candidates)
    cohort_normalized = {b.strip().lower() for b in in_cohort}
    return [c for c in candidates if c.strip().lower() in cohort_normalized]


def is_adult_use(state: str | None) -> bool:
    """True when the state is a recreational adult-use market."""
    if not state:
        return False
    return state.strip().upper() in ADULT_USE_STATES
