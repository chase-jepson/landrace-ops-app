"""Outlier-aware aggregation helpers for price calculations.

Issue #104: a single mispriced or anomalous SKU (a $0.01 sample, a $9,999
placeholder, a bulk-pack listing) can skew category-level averages and
misrepresent typical shelf prices in cohort comparisons. This module
provides IQR-winsorized aggregation: extreme values are clipped to the
1.5x-IQR fences before averaging.

Used by:
- api/services/pipeline/executor.py for per-category avg_price_cents
- api/services/scoring/improvements.py for cohort-vs-home category averages

Issue #132 (assortment analysis G/B/B percentile bands) will reuse this
machinery for per-(category, size) price cleaning. The current
implementation operates per category only; per-size segmentation arrives
with the size-normalization work referenced in #132.
"""

from __future__ import annotations

from statistics import median


# Below this threshold we don't have enough data to compute meaningful
# quartiles, so we fall back to a raw mean.
_MIN_SAMPLE_FOR_WINSORIZE = 8


def winsorized_mean(values: list[int | float]) -> float | None:
    """Return the IQR-winsorized mean of `values`.

    Steps:
    1. Drop None / falsy entries.
    2. If fewer than _MIN_SAMPLE_FOR_WINSORIZE remain, return raw mean.
    3. Compute Q1, Q3, IQR; cap each value to [Q1 - 1.5*IQR, Q3 + 1.5*IQR].
    4. Return mean of the clipped values.

    Returns None when no usable values remain.
    """
    cleaned = [v for v in values if v is not None and v > 0]
    if not cleaned:
        return None
    if len(cleaned) < _MIN_SAMPLE_FOR_WINSORIZE:
        return sum(cleaned) / len(cleaned)
    low, high = _iqr_fences(cleaned)
    clipped = [min(max(v, low), high) for v in cleaned]
    return sum(clipped) / len(clipped)


def winsorized_mean_int(values: list[int | float]) -> int | None:
    """Convenience: return winsorized_mean rounded to int (for cents)."""
    avg = winsorized_mean(values)
    if avg is None:
        return None
    return int(avg)


def _iqr_fences(values: list[int | float]) -> tuple[float, float]:
    """Compute the 1.5x-IQR low/high fences. Caller has already filtered None."""
    sorted_values = sorted(values)
    q1 = _quantile(sorted_values, 0.25)
    q3 = _quantile(sorted_values, 0.75)
    iqr = q3 - q1
    return q1 - 1.5 * iqr, q3 + 1.5 * iqr


def _quantile(sorted_values: list[int | float], q: float) -> float:
    """Linear-interpolated quantile from a sorted ascending list."""
    if not sorted_values:
        return 0
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    pos = (len(sorted_values) - 1) * q
    base = int(pos)
    rest = pos - base
    if base + 1 < len(sorted_values):
        return sorted_values[base] + rest * (sorted_values[base + 1] - sorted_values[base])
    return float(sorted_values[base])


def winsorized_median(values: list[int | float]) -> float | None:
    """Return median of values after IQR-winsorize trimming. Same fence rule
    as winsorized_mean but returns the median of the clipped sample. Useful
    when the operator-facing label says 'cohort median' but we still want
    to suppress single-SKU outliers."""
    cleaned = [v for v in values if v is not None and v > 0]
    if not cleaned:
        return None
    if len(cleaned) < _MIN_SAMPLE_FOR_WINSORIZE:
        return median(cleaned)
    low, high = _iqr_fences(cleaned)
    clipped = [min(max(v, low), high) for v in cleaned]
    return median(clipped)
