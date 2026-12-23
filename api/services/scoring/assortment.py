"""Good/Better/Best assortment coverage analysis (issue #132).

For each major category, compute price tier thresholds from the combined
home + cohort SKUs in that category, after IQR-winsorizing outliers and
normalizing prices to a per-category unit (so $/gram is comparable
across 1g and 3.5g flower SKUs, $/mg-THC is comparable across edible
package sizes, etc.). Then check whether the home menu has at least one
SKU in each tier. Missing tiers are the actionable assortment gaps.

Tiering uses k-means (k=3) on the normalized unit price; tier labels
are assigned by sorting the resulting centroids ascending. Categories
with fewer than ``MIN_BUCKET_SAMPLES`` SKUs across the combined pool
return ``insufficient_sample`` so the UI can hide / soften that row
instead of presenting unstable thresholds.

Per-category unit normalization:
  - Flower, pre-rolls: $ / gram
  - Concentrates, dabs: $ / gram
  - Edibles, capsules, beverages: $ / mg THC (when thc_pct present)
  - Vapes (cart, disposable): $ / gram (size in grams) or raw $ as fallback
  - Tinctures, topicals: $ / mL when size in mL, else $ / gram
  - Others: raw price

Falls back to raw $ when size parsing fails for a product, so missing
size data doesn't drop the SKU from the analysis.
"""
from __future__ import annotations

import re
from dataclasses import dataclass

from api.services.scoring.outliers import _iqr_fences
from api.services.scoring.types import NormalizedMenu, NormalizedProduct

MIN_BUCKET_SAMPLES = 20  # Per the spec; smaller buckets get an "insufficient_sample" marker.

# Categories we surface in the Assortment view, lower-cased. Anything not
# in this list is rolled into "Other" (skipped — Other is handled by #75).
ASSORTMENT_CATEGORIES: dict[str, tuple[str, ...]] = {
    'flower': ('flower',),
    'pre-roll': ('pre-roll', 'preroll', 'pre-rolls', 'prerolls'),
    'concentrate': ('concentrate', 'concentrates', 'dab', 'dabs'),
    'vape': (
        'vape', 'vapes', 'vape cartridge', 'vape cartridges',
        'vape disposable', 'vape disposables',
    ),
    'edible': ('edible', 'edibles'),
    'tincture': ('tincture', 'tinctures'),
    'topical': ('topical', 'topicals'),
    'beverage': ('beverage', 'beverages'),
    'capsule': ('capsule', 'capsules'),
}


@dataclass(frozen=True)
class _CatNorm:
    """A product normalized to (category_key, unit_price_cents).

    ``unit_price_cents`` is the price expressed in the category's
    canonical unit (cents per gram, cents per mg THC, etc.). The
    centroid-and-threshold math runs on this value so 1g and 3.5g flower
    SKUs land in the same distribution.
    """
    category: str
    unit_price: float
    raw_price_cents: int
    is_home: bool


def _canonical_category(raw: str | None) -> str | None:
    if not raw:
        return None
    lower = raw.strip().lower()
    for canonical, aliases in ASSORTMENT_CATEGORIES.items():
        if lower in aliases:
            return canonical
    return None


_GRAMS_RE = re.compile(r'(\d+(?:\.\d+)?)\s*g\b', re.IGNORECASE)
_MG_RE = re.compile(r'(\d+(?:\.\d+)?)\s*mg\b', re.IGNORECASE)
_ML_RE = re.compile(r'(\d+(?:\.\d+)?)\s*ml\b', re.IGNORECASE)
_OZ_FRACTION_RE = re.compile(r'(\d+)\s*/\s*(\d+)\s*oz', re.IGNORECASE)
_GRAMS_PER_OZ = 28.0  # Cannabis convention rounds 1oz = 28g, not 28.3495.


def _parse_grams(size: str | None) -> float | None:
    if not size:
        return None
    text = size.strip()
    m = _GRAMS_RE.search(text)
    if m:
        try:
            return float(m.group(1))
        except ValueError:
            pass
    m = _OZ_FRACTION_RE.search(text)
    if m:
        try:
            num = float(m.group(1))
            den = float(m.group(2))
            return (num / den) * _GRAMS_PER_OZ if den else None
        except (ValueError, ZeroDivisionError):
            pass
    return None


def _parse_mg(size: str | None) -> float | None:
    if not size:
        return None
    m = _MG_RE.search(size)
    if not m:
        return None
    try:
        return float(m.group(1))
    except ValueError:
        return None


def _parse_ml(size: str | None) -> float | None:
    if not size:
        return None
    m = _ML_RE.search(size)
    if not m:
        return None
    try:
        return float(m.group(1))
    except ValueError:
        return None


def _normalize_unit_price(p: NormalizedProduct, category: str) -> float | None:
    """Return the price in the category's unit (cents-per-unit) or None.

    None means we can't safely place this product in the unit-price
    distribution and it's dropped from tier analysis.
    """
    if not p.price_cents or p.price_cents <= 0:
        return None
    price = float(p.price_cents)
    if category in ('flower', 'pre-roll', 'concentrate'):
        grams = _parse_grams(p.size)
        return price / grams if grams and grams > 0 else None
    if category == 'edible':
        mg_thc = _parse_mg(p.size)
        # If size has explicit mg, treat that as total package mg THC and
        # divide; if not, fall back to raw price (better than dropping
        # the SKU entirely on a partially-attributed menu).
        if mg_thc and mg_thc > 0:
            return price / mg_thc
        return price
    if category == 'capsule':
        mg_thc = _parse_mg(p.size)
        if mg_thc and mg_thc > 0:
            return price / mg_thc
        return price
    if category == 'beverage':
        ml = _parse_ml(p.size)
        if ml and ml > 0:
            return price / ml
        return price
    if category == 'tincture':
        ml = _parse_ml(p.size)
        if ml and ml > 0:
            return price / ml
        grams = _parse_grams(p.size)
        if grams and grams > 0:
            return price / grams
        return price
    if category == 'topical':
        ml = _parse_ml(p.size)
        if ml and ml > 0:
            return price / ml
        return price
    if category == 'vape':
        grams = _parse_grams(p.size)
        if grams and grams > 0:
            return price / grams
        return price
    return price


def _gather_normalized(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> dict[str, list[_CatNorm]]:
    """Group home + cohort products by canonical category."""
    out: dict[str, list[_CatNorm]] = {}
    for p in home.products:
        cat = _canonical_category(p.category)
        if cat is None:
            continue
        unit = _normalize_unit_price(p, cat)
        if unit is None:
            continue
        out.setdefault(cat, []).append(
            _CatNorm(category=cat, unit_price=unit, raw_price_cents=p.price_cents or 0, is_home=True),
        )
    for menu in cohort:
        for p in menu.products:
            cat = _canonical_category(p.category)
            if cat is None:
                continue
            unit = _normalize_unit_price(p, cat)
            if unit is None:
                continue
            out.setdefault(cat, []).append(
                _CatNorm(category=cat, unit_price=unit, raw_price_cents=p.price_cents or 0, is_home=False),
            )
    return out


def _trim_outliers(values: list[float]) -> list[float]:
    """IQR-winsorize: cap to [Q1 - 1.5*IQR, Q3 + 1.5*IQR]."""
    if len(values) < 8:
        return list(values)
    low, high = _iqr_fences(values)
    return [max(low, min(high, v)) for v in values]


def _kmeans_three(values: list[float], *, max_iter: int = 30) -> tuple[float, float, float]:
    """1-D k-means with k=3. Returns (good, better, best) centroids ascending.

    Initial centroids placed at the 1/6, 1/2, 5/6 quantiles so we don't
    hit the empty-cluster pathology on bimodal price distributions. This
    is a vanilla implementation — sklearn would be overkill on a list
    that's bounded by the cohort's SKU count (typically a few hundred).
    """
    if len(values) < 3:
        v = sorted(values)
        return (v[0], v[len(v) // 2], v[-1])
    sorted_v = sorted(values)
    n = len(sorted_v)
    centroids = [
        sorted_v[n // 6],
        sorted_v[n // 2],
        sorted_v[(5 * n) // 6],
    ]
    for _ in range(max_iter):
        clusters: list[list[float]] = [[], [], []]
        for v in sorted_v:
            distances = [abs(v - c) for c in centroids]
            clusters[distances.index(min(distances))].append(v)
        new_centroids = [
            sum(c) / len(c) if c else centroids[i]
            for i, c in enumerate(clusters)
        ]
        if all(abs(a - b) < 1e-6 for a, b in zip(new_centroids, centroids)):
            centroids = new_centroids
            break
        centroids = new_centroids
    centroids.sort()
    return (centroids[0], centroids[1], centroids[2])


def _tier_bands(values: list[float]) -> tuple[float, float] | None:
    """Compute the two thresholds (good->better, better->best) on the centroids.

    Threshold = midpoint between adjacent centroids — the standard
    Voronoi boundary for 1-D k-means.
    """
    if len(values) < MIN_BUCKET_SAMPLES:
        return None
    trimmed = _trim_outliers(values)
    if not trimmed:
        return None
    good, better, best = _kmeans_three(trimmed)
    return ((good + better) / 2.0, (better + best) / 2.0)


def _classify(unit_price: float, bands: tuple[float, float]) -> str:
    """Return 'good' | 'better' | 'best' for a price given the two thresholds."""
    low, high = bands
    if unit_price <= low:
        return 'good'
    if unit_price <= high:
        return 'better'
    return 'best'


def assortment_coverage(
    home: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> list[dict]:
    """Return per-category G/B/B coverage rows.

    Each row:
        {
            'category': 'flower',
            'unit_label': '$/g',
            'sample_size': 412,
            'thresholds': {'good_max': 8.5, 'better_max': 13.2},  # cents-per-unit
            'home_counts': {'good': 4, 'better': 12, 'best': 0},
            'cohort_counts': {'good': 60, 'better': 240, 'best': 90},
            'missing_tiers': ['best'],
            'sufficient_sample': True,
            'verdict': 'carried',         # 'carried' | 'not_carried' | 'insufficient_sample'
            'not_carried': False,
        }

    Categories that fail the MIN_BUCKET_SAMPLES floor return a row with
    ``sufficient_sample=False`` and no thresholds, so the UI can render
    a "more data needed" placeholder instead of misleading bands.

    When the home stocks ZERO SKUs across all tiers of a category, the row
    is marked ``not_carried`` (verdict ``not_carried``) with an empty
    ``missing_tiers``. The operator deliberately skipped this class, so it
    is context - not three actionable missing-tier gaps. This mirrors the
    not_carried verdict in ``tier_band_coverage`` (issue #223 / #358) and
    lets the FE tell "you don't carry this" apart from "you carry it but
    miss tiers."
    """
    grouped = _gather_normalized(home, cohort)
    rows: list[dict] = []
    for category, items in grouped.items():
        all_prices = [it.unit_price for it in items]
        bands = _tier_bands(all_prices)
        unit_label = _UNIT_LABEL_BY_CATEGORY.get(category, '$')
        if bands is None:
            rows.append({
                'category': category,
                'unit_label': unit_label,
                'sample_size': len(items),
                'sufficient_sample': False,
                'thresholds': None,
                'home_counts': {'good': 0, 'better': 0, 'best': 0},
                'cohort_counts': {'good': 0, 'better': 0, 'best': 0},
                'missing_tiers': [],
                'verdict': 'insufficient_sample',
                'not_carried': False,
            })
            continue
        home_counts = {'good': 0, 'better': 0, 'best': 0}
        cohort_counts = {'good': 0, 'better': 0, 'best': 0}
        for it in items:
            tier = _classify(it.unit_price, bands)
            if it.is_home:
                home_counts[tier] += 1
            else:
                cohort_counts[tier] += 1
        # not_carried short-circuit (issue #358): when the home stocks ZERO
        # SKUs across all tiers of this category, the operator deliberately
        # doesn't carry it. That is context, not three actionable missing-tier
        # gaps - mirrors how tier_band_coverage handles not_carried (#223).
        home_total = sum(home_counts.values())
        not_carried = home_total == 0
        missing = (
            []
            if not_carried
            else [t for t in ('good', 'better', 'best') if home_counts[t] == 0]
        )
        verdict = 'not_carried' if not_carried else 'carried'
        rows.append({
            'category': category,
            'unit_label': unit_label,
            'sample_size': len(items),
            'sufficient_sample': True,
            'thresholds': {
                'good_max': round(bands[0], 2),
                'better_max': round(bands[1], 2),
            },
            'home_counts': home_counts,
            'cohort_counts': cohort_counts,
            'missing_tiers': missing,
            'verdict': verdict,
            'not_carried': not_carried,
        })
    # Sort: sufficient samples first, then larger samples. not_carried rows are
    # context (the operator skipped the class), so they sink below actionable
    # carried rows within the sufficient-sample group - mirrors #223.
    rows.sort(key=lambda r: (
        -int(r['sufficient_sample']),
        int(r.get('not_carried', False)),
        -r['sample_size'],
    ))
    return rows


_UNIT_LABEL_BY_CATEGORY: dict[str, str] = {
    'flower': '$/g',
    'pre-roll': '$/g',
    'concentrate': '$/g',
    'vape': '$/g',
    'edible': '$/mg THC',
    'capsule': '$/mg THC',
    'beverage': '$/mL',
    'tincture': '$/mL',
    'topical': '$/mL',
}
