"""Dimension: compliance_signals. THC disclosure + COA/batch/lab mentions.

NOTE on naming: the canonical key stays ``compliance_signals`` for storage
compatibility, but user-facing copy renders this as "Disclosure hygiene".
The dimension only measures THC% disclosure rate (where it's the right
metric) plus COA-in-description hint rate. Real compliance posture is
much wider (Metrc, agent cards, SOPs, recall response, label spine) and
this rubric does not measure those - calling the score "compliance"
overstates what the operator is being graded on. See PR 2.6 (#173, #246).

Iteration 9: rebalanced so a menu that discloses THC on every SKU but
doesn't surface COA links isn't sitting at zero. THC% disclosure carries
the bulk of the score because it's the single most universally useful
shopper signal; COA mentions are a bonus on top.

PR 2.6 (#158, #225): THC% denominator is now category-aware. Edibles,
beverages, tinctures, topicals, accessories, and plants don't disclose
THC as a percentage (mg per serving / mg per mL / not at all is the
standard). Including those in the denominator penalized operators for
following category convention. Only flower / pre-roll / vape /
concentrate SKUs count toward the THC% disclosure ratio. COA hints stay
across all products since lab-tested signal applies broadly.
"""
from __future__ import annotations

import re

from api.services.scoring.types import DimensionResult, NormalizedMenu, NormalizedProduct

DIMENSION = 'compliance_signals'

# Patterns that suggest a COA / lab disclosure in the description.
_COA_TOKENS = (
    'coa', 'batch', 'tested', 'lab', 'lab tested', 'lab-tested',
    'mg/g', 'thc:', 'cbd:', 'thca', 'cbg', 'pesticide', 'mycotoxin',
)

# Categories where THC% as a percentage is the standard disclosure.
# Edibles / beverages / tinctures use mg-per-serving (or mg/mL) instead;
# topicals, accessories, and plants don't disclose THC as a %. Including
# those categories in the denominator means a menu of correctly-labeled
# 100mg gummies gets penalized for not stamping "20%" on the package.
# Both 'pre-roll' and 'preroll' are accepted because NormalizedProduct
# may carry either spelling depending on the menu.
_THC_PCT_CATEGORIES = frozenset({
    'flower',
    'pre-roll', 'preroll', 'pre-rolls', 'prerolls',
    'vape', 'vapes', 'vape cartridge', 'vape cartridges',
    'vape disposable', 'vape disposables',
    'concentrate', 'concentrates', 'dab', 'dabs',
})


# Issue #319: vape hardware (batteries, chargers, empty cartridges)
# shows up under the "vape" category on most menus but carries
# zero cannabinoid content. Flagging it as "missing THC%" is
# meaningless and inflates the disclosure denominator. The pattern
# catches the common shapes:
#   - "710 Labs Black Battery"
#   - "Stiiizy Battery Pen"
#   - "Empty 510 Cartridge"
#   - "USB-C Charger"
#   - "Vape Hardware Bundle"
_VAPE_HARDWARE_PATTERN = re.compile(
    r"""
    \b(?:
        batter(?:y|ies)
        | charger
        | empty\s*cart(?:ridge)?s?
        | empty\s*510s?
        | hardware
        | accessor(?:y|ies)
        | usb[\s-]?c?
        | dock
        | stand
    )\b
    """,
    re.IGNORECASE | re.VERBOSE,
)


# Issue #293: categories where THC dose is disclosed in mg-per-serving
# (or mg/mL on tinctures, mg-per-can on beverages) instead of THC%.
# These absolutely belong in the
# disclosure denominator - silently excluding them under-reports the
# real coverage ratio and lets edibles-heavy menus look healthier than
# they are.
_MG_DOSED_CATEGORIES = frozenset({
    'edible', 'edibles',
    'tincture', 'tinctures',
    'beverage', 'beverages', 'drink', 'drinks',
})


# Matches "10mg", "100 mg", "2.5mg", "5MG", per-serving / per-piece
# variants ("10mg/serving", "5mg per piece"), and total-package amounts
# ("100mg total"). The dose has to look like a real cannabinoid dose -
# we reject standalone numbers like "milligrams of sugar" by requiring
# the mg suffix to attach directly. Used as a 'is this SKU labeled with
# its mg dose?' check, not for parsing the dose itself.
_MG_DOSE_PATTERN = re.compile(
    r'\b\d+(?:\.\d+)?\s*mg\b',
    re.IGNORECASE,
)


def _is_mg_dosed_category(category: str | None) -> bool:
    if not category:
        return False
    return category.strip().lower() in _MG_DOSED_CATEGORIES


def _has_mg_disclosure(product: NormalizedProduct) -> bool:
    """Issue #293: True when an edible / tincture / beverage SKU surfaces
    its mg dose anywhere a shopper would look. Conservative: a regex
    over name + description, not a structured mg_per_serving field
    we don't have today. The menu import can populate that
    field later; this check is forward-compatible because it just
    needs '#mg' to appear once.
    """
    haystack = ' '.join(filter(None, [product.name or '', product.description or '']))
    return bool(haystack and _MG_DOSE_PATTERN.search(haystack))


def _is_thc_pct_category(category: str | None) -> bool:
    if not category:
        return False
    return category.strip().lower() in _THC_PCT_CATEGORIES


def _is_vape_hardware(product: NormalizedProduct) -> bool:
    """Issue #319: True when this product is non-consumable hardware
    that should not be counted as a THC%-disclosure gap.

    Conservative match: requires the hardware keyword in the name so
    we don't drop genuinely-consumable SKUs that mention 'battery' in
    a marketing blurb. Doesn't consult `category` because hardware
    typically ships under the parent vape category on hosted
    menus and we're trying to filter within that group.
    """
    name = (product.name or '').strip()
    if not name:
        return False
    return bool(_VAPE_HARDWARE_PATTERN.search(name))


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    total = len(menu.products)
    thc_relevant_total = 0
    thc_disclosed = 0
    coa_hints = 0
    hardware_excluded = 0
    mg_dosed_total = 0
    mg_dosed_disclosed = 0
    for p in menu.products:
        is_thc_relevant = _is_thc_pct_category(p.category)
        # Issue #319: vape hardware (batteries, chargers, empty carts) is
        # category 'vape' on most menus but carries zero cannabinoid
        # content. Exclude from the THC-relevant denominator so a menu's
        # ratio doesn't tank because of accessory SKUs.
        if is_thc_relevant and _is_vape_hardware(p):
            is_thc_relevant = False
            hardware_excluded += 1
        if is_thc_relevant:
            thc_relevant_total += 1
            if p.thc_pct is not None:
                thc_disclosed += 1
        elif _is_mg_dosed_category(p.category):
            # Issue #293: edibles / tinctures / beverages disclose dose
            # in mg-per-serving, not THC%. They belong in the disclosure
            # denominator with a per-serving-mg check; the legacy code
            # silently dropped them which masked real coverage gaps on
            # edibles-heavy menus and let bogus cohort 'edible 10%' THC
            # readings slip through.
            mg_dosed_total += 1
            if _has_mg_disclosure(p):
                mg_dosed_disclosed += 1
        desc_low = (p.description or '').lower()
        if any(tok in desc_low for tok in _COA_TOKENS):
            coa_hints += 1

    # Issue #293: combine THC%-relevant SKUs and mg-dosed SKUs into one
    # disclosure denominator so an edibles-heavy operator gets graded
    # against the dose-coverage they're actually responsible for. When
    # both buckets are empty (accessory-only operator), grant full
    # credit because there's nothing to disclose.
    disclosure_denominator = thc_relevant_total + mg_dosed_total
    disclosure_numerator = thc_disclosed + mg_dosed_disclosed
    if disclosure_denominator > 0:
        disclosure_ratio = disclosure_numerator / disclosure_denominator
    else:
        disclosure_ratio = 1.0
    # Kept on the evidence blob for backwards-compat with downstream
    # consumers that read thc_ratio directly. mg-dosed SKUs don't move
    # this number.
    if thc_relevant_total > 0:
        thc_ratio = thc_disclosed / thc_relevant_total
    else:
        thc_ratio = 1.0
    if mg_dosed_total > 0:
        mg_ratio = mg_dosed_disclosed / mg_dosed_total
    else:
        mg_ratio = 1.0
    coa_ratio = coa_hints / total

    # 70% from combined dose disclosure (THC% for flower/vape/concentrate/
    # preroll, mg-per-serving for edibles/tinctures/beverages), 30% from
    # COA hints (a stronger compliance signal but rare on public menus).
    thc_component = 70.0 * disclosure_ratio
    coa_component = 30.0 * coa_ratio
    raw = thc_component + coa_component

    # a store with essentially zero COA
    # signal could still score in the 70s by riding THC% disclosure alone
    # and end up labeled "a Win" in the Disclosure Hygiene card. That
    # reads as safe when it isn't - if an operator carries flower / vape
    # / concentrate / preroll and still never surfaces lab results, the
    # dimension should fail loudly. Hard floor: when the menu has
    # THC%-relevant SKUs AND COA mentions cover less than 40% of those
    # SKUs, cap the dimension at 50 (the band that renders as "needs
    # work", not "winning"). Pure-edibles / accessory-only menus skip
    # the floor since they have no flower-equivalent SKU to lab-test.
    coa_floor_applied = False
    if thc_relevant_total > 0 and coa_ratio < 0.4 and raw > 50.0:
        raw = 50.0
        coa_floor_applied = True

    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'thc_disclosed_count': thc_disclosed,
            'thc_relevant_total': thc_relevant_total,
            'coa_hint_count': coa_hints,
            'total': total,
            'thc_ratio': round(thc_ratio, 3),
            'coa_ratio': round(coa_ratio, 3),
            'coa_floor_applied': coa_floor_applied,
            # Issue #319: exposed for the FE so the operator sees what
            # the rubric excluded from the denominator instead of
            # silently dropping accessory SKUs.
            'hardware_excluded_count': hardware_excluded,
            # Issue #293: mg-per-serving disclosure for edibles /
            # tinctures / beverages. Kept separate so the FE can
            # surface a 'X of Y edibles have mg labeled' counter.
            'mg_dosed_total': mg_dosed_total,
            'mg_dosed_disclosed_count': mg_dosed_disclosed,
            'mg_ratio': round(mg_ratio, 3),
            'disclosure_ratio': round(disclosure_ratio, 3),
        },
    )
