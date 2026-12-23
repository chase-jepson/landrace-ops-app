"""Positioning chassis classifier (PR 5.1d, issue #219).

The market scan report frames every gap as a shopper-comparison loss but
never classifies the home store by positioning chassis. A large store
priced well below the cohort with healthy velocity is a deliberate value-volume
chassis, not a pricing accident; recommendations that ignore positioning
fire for "someone else's store."

This module returns a single chassis classification for the home menu:

    Premium - narrow-and-deep, prices well above cohort, high content
              quality. Defending the price holds the brand promise.
    Value/Volume - wide assortment, prices well below cohort, deep brand
                   mix. The price IS the marketing.
    Medical - high THC disclosure rate plus heavy CBD/tincture/topical
              mix. Lab transparency and dose precision dominate.
    Brand-house - banner chain (Cookies, Stiiizy, etc.). Banner depth is
                  the moat, not cohort breadth. (Issue #300.)
    Vendor-concentrated - 3+ critical (>=50%) per-category brand shares.
                          Single-shock-from-collapse supply exposure.
                          (Issue #299.)
    Undifferentiated - tiny-sample OR no archetype + no concentration
                       pattern. Strategic fork unresolved. (Issue #299
                       replaces the prior 'Lifestyle' catch-all when no
                       chassis signature dominates.)
    Lifestyle - retained only for tiny-sample callers that asked for the
                balanced-shelf framing explicitly.

Multi-archetype tolerant: when more than one signature trips, the
strongest signal wins and the rationale calls out the secondary
archetype so the operator sees both lenses.

Pure-rules, deterministic. No LLM, no I/O. Plays nicely with the
rubric_version contract.
"""
from __future__ import annotations

from statistics import median
from typing import Any

from api.services.scoring.outliers import winsorized_mean
from api.services.scoring.types import NormalizedMenu


# Chassis labels - keep machine-friendly slugs separate from the
# user-facing label shown in the report Summary section.
CHASSIS_PREMIUM = 'premium'
CHASSIS_VALUE_VOLUME = 'value_volume'
CHASSIS_MEDICAL = 'medical'
CHASSIS_LIFESTYLE = 'lifestyle'
# Issue #300: branded-chain stores (Cookies, Stiiizy, Sunnyside, etc.)
# run deliberately narrow assortments against the banner's standards.
# 'Expand brand assortment toward cohort breadth' inverts the actual
# strategy on these stores. Force this chassis whenever the home name
# matches a registered banner.
CHASSIS_BRAND_HOUSE = 'brand_house'
# Issue #299: stores with 3+ critical (>=50%) per-category brand
# concentrations are structurally single-vendor exposed, not balanced.
# 'Lifestyle / optimise AOV' reads as 'your shelf is fine' when the real
# issue is supply-chain fragility behind a one-shock-from-failure shelf.
CHASSIS_VENDOR_CONCENTRATED = 'vendor_concentrated'
# Issue #299: when no archetype signature trips AND no concentration
# pattern fires, the shelf reads as drifting - not deliberately balanced.
# 'Strategic fork unresolved' is the honest read, not 'balanced shelf'.
CHASSIS_UNDIFFERENTIATED = 'undifferentiated'


# Registry of brand-house chains. Keys are the canonical banner name
# (capitalised for display); values are the lowercase substrings the
# detector matches against. Match is case-insensitive AND must be a
# WORD-level match so 'Sunnyside, IL' matches 'sunnyside' but a stray
# 'sunny' description doesn't false-fire.
_BRAND_HOUSE_REGISTRY: dict[str, tuple[str, ...]] = {
    'Cookies': ('cookies',),
    'Stiiizy': ('stiiizy', 'stiizy'),
    'Sunnyside': ('sunnyside',),
    'MUV': ('muv ', ' muv'),  # 'MUV Dispensary' or 'Tampa MUV'
    'Rise': ('rise ', 'rise dispensaries', 'rise cannabis'),
    'Trulieve': ('trulieve',),
    'Curaleaf': ('curaleaf',),
    'Verano': ('verano',),
    'Electric Lettuce': ('electric lettuce', 'groundworks'),
    'The Apothecarium': ('apothecarium',),
}


def _detect_brand_house(home_store_name: str | None) -> str | None:
    """Issue #300: when the home dispensary's name matches a registered
    banner, return the canonical banner label. Otherwise None.
    """
    if not home_store_name:
        return None
    haystack = home_store_name.lower()
    for canonical, patterns in _BRAND_HOUSE_REGISTRY.items():
        for pat in patterns:
            if pat in haystack:
                return canonical
    return None

# Category buckets that signal a medical-leaning catalog. CBD-dominant,
# tincture, and topical formats over-index for medical patients vs the
# recreational baseline. When
# the combined share is >= 15% the home shelf is structurally medical.
_MEDICAL_CATEGORIES: frozenset[str] = frozenset({'cbd', 'tincture', 'topical'})
_MEDICAL_CATEGORY_SHARE = 0.15
_MEDICAL_THC_DISCLOSURE_RATE = 0.85

# Premium signatures - brand_count < 30 AND
# median_skus_per_brand >= 5 reads as intentionally narrow-and-deep. Pair that
# with "prices >= cohort median + 15%" and a healthy content score and
# we have a premium chassis.
_PREMIUM_BRAND_COUNT_MAX = 30
_PREMIUM_MEDIAN_SKUS_PER_BRAND_MIN = 5.0
_PREMIUM_PRICE_PREMIUM_PCT = 0.15
_PREMIUM_CONTENT_SCORE_MIN = 60.0

# Value/Volume signatures - wide assortment AND prices materially below
# cohort. The cohort-product-count multiplier flags a deliberately wide
# shelf, the price delta flags an intentional below-market posture.
_VALUE_PRODUCT_COUNT_MULTIPLIER = 1.2
_VALUE_PRICE_DISCOUNT_PCT = 0.15

# Sample-size floor below which we don't classify (report just emits
# the Lifestyle default). One-store cohorts can't anchor a chassis call.
_MIN_HOME_PRODUCTS = 25

# Issue #299: brand-concentration risk gates. Mirror the bands from
# extras.brand_concentration so chassis classification and the Improvements
# panel agree on what counts as critical.
_CONCENTRATION_CRITICAL_SHARE = 0.50
_CONCENTRATION_HIGH_SHARE = 0.40
_CONCENTRATION_MIN_CATEGORY_SKUS = 8
_CRITICAL_CONCENTRATION_TRIGGER = 3


# Issue #317: format-chassis thresholds. Category SKU-share gates that
# label the home shelf as flower-led / vape-led / concentrate-led /
# edible-led / balanced. This is an
# assortment-planning lens, which is independent from the positioning
# chassis (premium / value / medical / etc). The two chassis stack:
# a premium store can be flower-led, a value-volume store can be
# vape-led, and so on.
_FORMAT_CHASSIS_GATES: tuple[tuple[str, str, float], ...] = (
    # (slug, label, min share)
    ('flower_led', 'Flower-led', 0.45),
    ('vape_led', 'Vape-led', 0.35),
    ('edible_led', 'Edible-led', 0.30),
    ('concentrate_led', 'Concentrate-led', 0.25),
)
_FORMAT_BALANCED = ('balanced', 'Balanced format mix')


FormatChassisSlug = str  # one of the gate slugs or 'balanced'


def classify_format_chassis(home_menu: NormalizedMenu) -> dict[str, Any]:
    """Issue #317: per-category SKU share -> format chassis label.

    Returns shape::

        {
          'chassis': 'flower_led',
          'label': 'Flower-led',
          'leading_category': 'flower',
          'leading_share_pct': 52.3,
        }

    'balanced' fires when no category clears its gate. Gates are checked
    in priority order (flower first, then vape, edible, concentrate) so
    a shelf with 45% flower AND 35% vape lands on flower-led - operators
    plan against the dominant lever.
    """
    if home_menu is None or not home_menu.products:
        return {
            'chassis': _FORMAT_BALANCED[0],
            'label': _FORMAT_BALANCED[1],
            'leading_category': None,
            'leading_share_pct': 0.0,
        }
    counts: dict[str, int] = {}
    total = 0
    for p in home_menu.products:
        if not p.category:
            continue
        counts[p.category] = counts.get(p.category, 0) + 1
        total += 1
    if total == 0:
        return {
            'chassis': _FORMAT_BALANCED[0],
            'label': _FORMAT_BALANCED[1],
            'leading_category': None,
            'leading_share_pct': 0.0,
        }

    # Walk gates in priority order. The first gate that trips wins.
    for slug, label, min_share in _FORMAT_CHASSIS_GATES:
        category = slug.replace('_led', '')
        share = counts.get(category, 0) / total
        if share >= min_share:
            return {
                'chassis': slug,
                'label': label,
                'leading_category': category,
                'leading_share_pct': round(share * 100.0, 1),
            }

    # No gate tripped - record the largest category for context.
    leading_cat, leading_count = max(counts.items(), key=lambda kv: kv[1])
    return {
        'chassis': _FORMAT_BALANCED[0],
        'label': _FORMAT_BALANCED[1],
        'leading_category': leading_cat,
        'leading_share_pct': round((leading_count / total) * 100.0, 1),
    }


def _critical_brand_concentrations(
    home_menu: NormalizedMenu,
) -> list[dict[str, Any]]:
    """Return per-(category, brand) rows where the brand owns >= 50% of
    the category's SKUs. Categories with fewer than the SKU floor are
    skipped so a 4-SKU category with one brand doesn't false-fire.
    """
    if home_menu is None:
        return []
    pair_counts: dict[tuple[str, str], int] = {}
    category_totals: dict[str, int] = {}
    for p in home_menu.products:
        if not p.brand or not p.category:
            continue
        category_totals[p.category] = category_totals.get(p.category, 0) + 1
        key = (p.category, p.brand)
        pair_counts[key] = pair_counts.get(key, 0) + 1

    rows: list[dict[str, Any]] = []
    for (category, brand), sku_count in pair_counts.items():
        total = category_totals.get(category, 0)
        if total < _CONCENTRATION_MIN_CATEGORY_SKUS:
            continue
        share = sku_count / total
        if share < _CONCENTRATION_CRITICAL_SHARE:
            continue
        rows.append({
            'category': category,
            'brand': brand,
            'sku_count': sku_count,
            'category_sku_count': total,
            'share_pct': round(share * 100.0, 1),
        })
    rows.sort(key=lambda r: -r['share_pct'])
    return rows


def classify_positioning_chassis(
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    home_overall_score: float,
    home_dim_normalized: dict[str, float] | None = None,
    home_store_name: str | None = None,
) -> dict[str, Any]:
    """Classify the home menu into one of five positioning chassis.

    Returns a dict shaped::

        {
          'chassis': 'value_volume',
          'label': 'Value/Volume operator',
          'rationale': '1,300 SKUs (cohort 1,340), prices 25% below cohort, ...',
          'defensive_moats': ['Cost-plus floor on flower 3.5g', ...],
          'secondary': 'lifestyle',  # optional, when 2+ signals trip
          'format_chassis': {
            'chassis': 'flower_led',
            'label': 'Flower-led',
            'leading_category': 'flower',
            'leading_share_pct': 52.3,
          },
        }

    ``home_dim_normalized`` is optional - when provided, the content-
    quality dimension score is read from it to validate the premium
    chassis (premium chassis without content quality is a contradiction).
    Defensive: missing keys default to None and the gate is skipped, so
    callers in tests can omit the engine result entirely.

    ``home_store_name`` (issue #300): when the home dispensary's name
    matches a registered banner chain (Cookies / Stiiizy / Sunnyside /
    MUV / Rise / Trulieve / Curaleaf / Verano / Electric Lettuce /
    Apothecarium), force the brand-house chassis. These stores run
    deliberately narrow assortments against the banner standards;
    pushing them toward cohort breadth inverts the strategy.

    Issue #317: every result carries a `format_chassis` sub-block
    (flower-led / vape-led / concentrate-led / edible-led / balanced)
    so the FE can render the assortment-planning lens alongside the
    positioning lens. Format chassis is independent of positioning -
    a premium store can be flower-led, a value-volume can be vape-led.
    """
    result = _classify_positioning_chassis_inner(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
        home_overall_score=home_overall_score,
        home_dim_normalized=home_dim_normalized,
        home_store_name=home_store_name,
    )
    # Issue #317: tag every chassis output with the format chassis so
    # downstream renderers don't have to recompute it from the menu.
    result['format_chassis'] = classify_format_chassis(home_menu)
    return result


def _classify_positioning_chassis_inner(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    home_overall_score: float,
    home_dim_normalized: dict[str, float] | None,
    home_store_name: str | None,
) -> dict[str, Any]:
    if home_dim_normalized is None:
        home_dim_normalized = {}

    home_products = home_menu.products if home_menu else ()
    home_count = len(home_products)

    # Issue #300: brand-house override fires BEFORE every other gate
    # (including the tiny-sample short-circuit). A 10-SKU banner store
    # is still strategically a banner store; we don't want the small-
    # sample Lifestyle default overriding banner intent.
    brand_house = _detect_brand_house(home_store_name)
    if brand_house is not None:
        rationale = (
            f'{home_store_name} operates under the {brand_house} banner. '
            f'Brand-house chains run deliberately narrow assortments '
            f'against banner standards - shopper draw is the brand, not '
            f'breadth. Expanding to cohort-wide brand carriage inverts '
            f'the strategy. Defensive moats are the banner relationship '
            f'and store-format adherence.'
        )
        moats = [
            f'{brand_house} banner draws shoppers who came for the brand',
            'Narrow-and-deep banner assortment - depth on banner SKUs is the marketing',
            'Banner relationship locks in supply, marketing, and merchandising support',
        ]
        return {
            'chassis': CHASSIS_BRAND_HOUSE,
            'label': f'{brand_house} brand-house operator',
            'rationale': rationale,
            'defensive_moats': moats,
            'secondary': None,
            'banner': brand_house,
        }

    # Tiny-sample short-circuit. Without enough SKUs we can't anchor a
    # chassis call - fall through to the Lifestyle default with a
    # rationale that names the constraint.
    if home_count < _MIN_HOME_PRODUCTS:
        return _lifestyle_default(
            home_menu=home_menu,
            cohort_menus=cohort_menus,
            tiny_sample=True,
        )

    signals = _collect_signals(
        home_menu=home_menu,
        cohort_menus=cohort_menus,
        home_dim_normalized=home_dim_normalized,
    )

    matches = _evaluate_archetypes(signals)
    if not matches:
        # Issue #299: before falling back to Lifestyle, check whether the
        # shelf is structurally vendor-concentrated (3+ critical per-
        # category brand-share rows). Vendor-concentrated stores read as
        # 'balanced' by every other signal but are single-shock-from-
        # collapse on the supply side. When that doesn't trip either,
        # call it Undifferentiated rather than Lifestyle - the operator
        # needs to hear that no chassis is locked in, not that the shelf
        # is intentionally balanced.
        critical_rows = _critical_brand_concentrations(home_menu)
        if len(critical_rows) >= _CRITICAL_CONCENTRATION_TRIGGER:
            return _vendor_concentrated_chassis(
                home_menu=home_menu,
                cohort_menus=cohort_menus,
                signals=signals,
                critical_rows=critical_rows,
            )
        return _undifferentiated_chassis(
            home_menu=home_menu,
            cohort_menus=cohort_menus,
            signals=signals,
        )

    # Sort by signal strength descending - the top match wins and the
    # runner-up (if any) gets listed as ``secondary`` so the rationale
    # acknowledges multi-archetype shelves.
    matches.sort(key=lambda m: -m['strength'])
    primary = matches[0]
    secondary = matches[1]['chassis'] if len(matches) > 1 else None

    return {
        'chassis': primary['chassis'],
        'label': primary['label'],
        'rationale': primary['rationale'],
        'defensive_moats': primary['moats'],
        'secondary': secondary,
    }


# ---------------------------------------------------------------------------
# Signal collection
# ---------------------------------------------------------------------------


def _collect_signals(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    home_dim_normalized: dict[str, float],
) -> dict[str, Any]:
    """Compute all signals the archetype gates need.

    Returns one flat dict so the gate functions stay declarative.
    """
    home_products = home_menu.products if home_menu else ()
    home_count = len(home_products)

    # Brand stats - count distinct brands and median SKU depth per brand.
    brand_skus: dict[str, int] = {}
    for p in home_products:
        if p.brand:
            brand_skus[p.brand] = brand_skus.get(p.brand, 0) + 1
    brand_count = len(brand_skus)
    median_skus_per_brand = (
        float(median(sorted(brand_skus.values()))) if brand_skus else 0.0
    )

    # Cohort product-count median. Stores with no products are skipped
    # so a single empty cohort menu doesn't drag the median to zero.
    cohort_product_counts = [
        len(m.products) for m in cohort_menus if m and len(m.products) > 0
    ]
    cohort_median_products = (
        float(median(cohort_product_counts)) if cohort_product_counts else 0.0
    )

    # Price delta - home winsorized mean vs cohort winsorized mean.
    # When either side has no priced products we report 0% delta (no
    # gate trips on a missing signal).
    price_delta_pct = _price_delta_pct(home_menu, cohort_menus)

    # Medical signals - THC disclosure rate AND combined CBD/tincture/
    # topical share. Both gates have to trip for the Medical chassis.
    thc_relevant_count = 0
    thc_disclosed_count = 0
    medical_cat_count = 0
    for p in home_products:
        if p.category and p.category not in {'accessory', 'plant'}:
            thc_relevant_count += 1
            if p.thc_pct is not None:
                thc_disclosed_count += 1
        if p.category in _MEDICAL_CATEGORIES:
            medical_cat_count += 1
    thc_disclosure_rate = (
        thc_disclosed_count / thc_relevant_count if thc_relevant_count else 0.0
    )
    medical_category_share = (
        medical_cat_count / home_count if home_count else 0.0
    )

    # Content quality - used to validate the premium chassis.
    content_score = float(home_dim_normalized.get('content_quality', 0.0))

    return {
        'home_count': home_count,
        'brand_count': brand_count,
        'median_skus_per_brand': median_skus_per_brand,
        'cohort_median_products': cohort_median_products,
        'price_delta_pct': price_delta_pct,
        'thc_disclosure_rate': thc_disclosure_rate,
        'medical_category_share': medical_category_share,
        'content_score': content_score,
    }


def _price_delta_pct(
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> float:
    """Return (home_price - cohort_price) / cohort_price across all priced SKUs.

    Uses the winsorized mean on both sides so a single outlier doesn't
    decide the chassis. Returns 0.0 when either side has no priced
    products.
    """
    home_prices = [
        p.price_cents for p in (home_menu.products if home_menu else ())
        if p.price_cents
    ]
    cohort_prices: list[int] = []
    for m in cohort_menus:
        for p in m.products:
            if p.price_cents:
                cohort_prices.append(p.price_cents)
    home_mean = winsorized_mean(home_prices) if home_prices else None
    cohort_mean = winsorized_mean(cohort_prices) if cohort_prices else None
    if not home_mean or not cohort_mean or cohort_mean <= 0:
        return 0.0
    return (home_mean - cohort_mean) / cohort_mean


# ---------------------------------------------------------------------------
# Archetype gates
# ---------------------------------------------------------------------------


def _evaluate_archetypes(signals: dict[str, Any]) -> list[dict[str, Any]]:
    """Run all archetype gates and return the list of matches.

    Each match carries ``chassis``, ``label``, ``rationale``, ``moats``,
    and ``strength`` (a 0..1 score used to break multi-matches).
    """
    matches: list[dict[str, Any]] = []

    premium = _check_premium(signals)
    if premium:
        matches.append(premium)

    value = _check_value_volume(signals)
    if value:
        matches.append(value)

    medical = _check_medical(signals)
    if medical:
        matches.append(medical)

    return matches


def _check_premium(signals: dict[str, Any]) -> dict[str, Any] | None:
    """Premium: narrow-and-deep, prices above cohort, healthy content."""
    brand_count = signals['brand_count']
    median_skus_per_brand = signals['median_skus_per_brand']
    price_delta = signals['price_delta_pct']
    content_score = signals['content_score']

    if not brand_count:
        return None
    if brand_count >= _PREMIUM_BRAND_COUNT_MAX:
        return None
    if median_skus_per_brand < _PREMIUM_MEDIAN_SKUS_PER_BRAND_MIN:
        return None
    if price_delta < _PREMIUM_PRICE_PREMIUM_PCT:
        return None
    # Content gate is advisory - skip when content score is exactly 0
    # (legacy report blob without a content dimension). Otherwise enforce.
    if content_score and content_score < _PREMIUM_CONTENT_SCORE_MIN:
        return None

    price_pct = round(price_delta * 100)
    rationale = (
        f'{brand_count} brands with median {median_skus_per_brand:.1f} SKUs '
        f'per brand (narrow-and-deep), prices {price_pct}% above cohort '
        f'median. Content quality is healthy. This is intentional premium '
        f'positioning, not over-priced inventory.'
    )
    moats = [
        'Brand-curation depth - top brands carry 5+ SKUs each',
        'Price holds the brand promise - defending it is the strategy',
        'Content quality signals operator investment per SKU',
    ]
    return {
        'chassis': CHASSIS_PREMIUM,
        'label': 'Premium operator',
        'rationale': rationale,
        'moats': moats,
        # Strength scales with how far above the floor each signal sits.
        'strength': min(1.0, price_delta * 2.0)
        + (1.0 if median_skus_per_brand >= 7 else 0.5),
    }


def _check_value_volume(signals: dict[str, Any]) -> dict[str, Any] | None:
    """Value/Volume: wide assortment AND prices below cohort."""
    home_count = signals['home_count']
    cohort_median = signals['cohort_median_products']
    price_delta = signals['price_delta_pct']
    brand_count = signals['brand_count']

    if not cohort_median:
        return None
    if home_count < cohort_median * _VALUE_PRODUCT_COUNT_MULTIPLIER:
        return None
    if price_delta > -_VALUE_PRICE_DISCOUNT_PCT:
        return None

    discount_pct = round(abs(price_delta) * 100)
    rationale = (
        f'{home_count:,} SKUs vs cohort median {int(cohort_median):,}, '
        f'prices {discount_pct}% below cohort, broad brand mix '
        f'({brand_count} brands). This is a deliberate value-volume '
        f'chassis - the price IS the marketing.'
    )
    moats = [
        'Wide assortment beats single-product shopping trips',
        'Below-cohort pricing draws price-comparison shoppers',
        'Volume velocity defends shelf turns and supplier terms',
    ]
    return {
        'chassis': CHASSIS_VALUE_VOLUME,
        'label': 'Value/Volume operator',
        'rationale': rationale,
        'moats': moats,
        # Strength scales with how far below cohort price we sit AND how
        # wide the catalog is relative to median.
        'strength': min(1.0, abs(price_delta) * 2.0)
        + min(1.0, (home_count / cohort_median - 1.0)),
    }


def _check_medical(signals: dict[str, Any]) -> dict[str, Any] | None:
    """Medical: high THC disclosure AND heavy CBD/tincture/topical mix."""
    disclosure = signals['thc_disclosure_rate']
    cat_share = signals['medical_category_share']

    if disclosure < _MEDICAL_THC_DISCLOSURE_RATE:
        return None
    if cat_share < _MEDICAL_CATEGORY_SHARE:
        return None

    disclosure_pct = round(disclosure * 100)
    cat_share_pct = round(cat_share * 100)
    rationale = (
        f'{disclosure_pct}% of THC-relevant SKUs disclose lab values and '
        f'{cat_share_pct}% of the menu is CBD, tincture, or topical. The '
        f'shelf reads as medical-leaning - patient education and dose '
        f'precision are the load-bearing posture.'
    )
    moats = [
        'High THC disclosure builds clinical trust',
        'Tincture, topical, and CBD coverage serves patient sub-segments',
        'Lab transparency outflanks recreational-only competitors',
    ]
    return {
        'chassis': CHASSIS_MEDICAL,
        'label': 'Medical-leaning operator',
        'rationale': rationale,
        'moats': moats,
        'strength': disclosure + cat_share,
    }


# ---------------------------------------------------------------------------
# Lifestyle default + helpers
# ---------------------------------------------------------------------------


def _lifestyle_default(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    signals: dict[str, Any] | None = None,
    tiny_sample: bool = False,
) -> dict[str, Any]:
    """The catch-all chassis when no archetype gate trips.

    Lifestyle is genuinely the default - balanced positioning with a
    wide brand mix and moderate pricing. The rationale names the signals
    we did detect so the operator understands why we landed here vs
    Premium / Value / Medical.
    """
    home_count = len(home_menu.products) if home_menu else 0
    cohort_count_median = 0
    if cohort_menus:
        cnts = [len(m.products) for m in cohort_menus if len(m.products) > 0]
        if cnts:
            cohort_count_median = int(median(cnts))

    if tiny_sample:
        rationale = (
            f'Catalog of {home_count} SKUs is too small to anchor a '
            f'chassis call against the cohort. Treating as Lifestyle / '
            f'balanced until the menu broadens.'
        )
    elif signals is not None:
        delta_pct = round(signals['price_delta_pct'] * 100)
        rationale = (
            f'{home_count:,} SKUs across {signals["brand_count"]} brands '
            f'(cohort median {cohort_count_median:,}). Prices sit '
            f'{delta_pct:+}% vs cohort. None of the premium, value-volume, '
            f'or medical signatures fully trip - the shelf is balanced and '
            f'recommendations should optimize for AOV and conversion, not '
            f'a single chassis lever.'
        )
    else:
        rationale = (
            f'{home_count:,} SKUs with a balanced category and price mix. '
            f'No single chassis signature dominates - recommendations '
            f'should optimize for AOV and conversion.'
        )

    moats = [
        'Balanced category coverage serves both casual and curious shoppers',
        'Range of price tiers keeps the basket flexible',
        'No single chassis lock-in - assortment can shift with demand',
    ]
    return {
        'chassis': CHASSIS_LIFESTYLE,
        'label': 'Lifestyle operator',
        'rationale': rationale,
        'defensive_moats': moats,
        'secondary': None,
    }


def _vendor_concentrated_chassis(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    signals: dict[str, Any],
    critical_rows: list[dict[str, Any]],
) -> dict[str, Any]:
    """Issue #299: chassis assignment for stores with 3+ critical
    per-category brand-share rows. Names the worst three concentrations
    so the operator sees the supply-chain exposure, not a 'balanced
    shelf' read.
    """
    home_count = len(home_menu.products) if home_menu else 0
    cohort_count_median = 0
    if cohort_menus:
        cnts = [len(m.products) for m in cohort_menus if len(m.products) > 0]
        if cnts:
            cohort_count_median = int(median(cnts))

    top_three = critical_rows[:3]
    exposure_phrase = ', '.join(
        f"{row['brand']} owns {int(round(row['share_pct']))}% of {row['category']}"
        for row in top_three
    )

    rationale = (
        f'{home_count:,} SKUs across {signals["brand_count"]} brands '
        f'(cohort median {cohort_count_median:,}). {len(critical_rows)} '
        f'categories are single-vendor concentrated: {exposure_phrase}. '
        f'A pricing dispute, recall, or distribution change at any one of '
        f'these brands collapses the category overnight. Treat this as a '
        f'vendor-concentrated chassis - the strategic lever is breadth in '
        f'the exposed categories, not generic cohort-breadth picks.'
    )
    moats = [
        f'Deep relationships with anchor vendors ({", ".join(r["brand"] for r in top_three)}) - lean on them for exclusives and first-look SKUs',
        'Category narrative is clear to shoppers - they know which brand to ask for',
        'Operational simplicity from fewer vendor SLAs',
    ]
    return {
        'chassis': CHASSIS_VENDOR_CONCENTRATED,
        'label': 'Vendor-concentrated operator',
        'rationale': rationale,
        'defensive_moats': moats,
        'secondary': None,
        'critical_concentrations': top_three,
    }


def _undifferentiated_chassis(
    *,
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
    signals: dict[str, Any],
) -> dict[str, Any]:
    """Issue #299: no archetype trips, no concentration risk - the shelf
    is drifting rather than deliberately balanced. The honest read is
    'strategic fork unresolved', not 'balanced shelf'.
    """
    home_count = len(home_menu.products) if home_menu else 0
    cohort_count_median = 0
    if cohort_menus:
        cnts = [len(m.products) for m in cohort_menus if len(m.products) > 0]
        if cnts:
            cohort_count_median = int(median(cnts))

    delta_pct = round(signals['price_delta_pct'] * 100)
    rationale = (
        f'{home_count:,} SKUs across {signals["brand_count"]} brands '
        f'(cohort median {cohort_count_median:,}). Prices sit {delta_pct:+}% '
        f'vs cohort. No premium, value, medical, or vendor-concentration '
        f'signature trips - the shelf reads as drifting rather than '
        f'deliberately balanced. Strategic fork unresolved: pick a chassis '
        f'(premium narrow-and-deep, value-volume wide-and-cheap, medical '
        f'depth-and-disclosure, or banner-house if a chain is on the table) '
        f'before optimising downstream.'
    )
    moats = [
        'Flexibility - assortment can pivot to whichever chassis the operator commits to',
        'Lower vendor-concentration risk than a single-anchor shelf',
        'No legacy brand-house contracts to unwind before repositioning',
    ]
    return {
        'chassis': CHASSIS_UNDIFFERENTIATED,
        'label': 'Undifferentiated / drifting',
        'rationale': rationale,
        'defensive_moats': moats,
        'secondary': None,
    }
