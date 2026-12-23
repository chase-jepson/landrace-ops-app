"""Dimension: freshness_activity. Recency of last_menu_update_at + % in_stock (D-06, D-14)."""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.scoring.types import DimensionResult, NormalizedMenu

DIMENSION = 'freshness_activity'


def score(menu: NormalizedMenu, cohort: list[NormalizedMenu]) -> DimensionResult:
    if not menu.products:
        return DimensionResult(
            dimension=DIMENSION,
            raw_score=0.0,
            evidence={'reason': 'empty_menu', 'product_count': 0},
        )

    now = datetime.now(timezone.utc)

    # 60% weight: recency of last_menu_update_at
    # Issue #165: without last_menu_update_at, we have zero evidence the menu
    # is being maintained at all, so the default is 30 and not a neutral 50.
    age_hours: float | None = None
    recency_score = 30.0  # no signal at all (D-14, issue #165)
    if menu.last_menu_update_at is not None:
        age_hours = (now - menu.last_menu_update_at).total_seconds() / 3600.0
        if age_hours < 24:
            recency_score = 100.0
        elif age_hours < 72:
            recency_score = 75.0
        elif age_hours < 168:  # 1 week
            recency_score = 50.0
        elif age_hours < 720:  # 1 month
            recency_score = 25.0
        else:
            recency_score = 10.0

    # 40% weight: in-stock ratio (neutral 50 if unknown)
    known = [p for p in menu.products if p.in_stock is not None]
    instock_ratio: float | None = None
    if known:
        instock_ratio = sum(1 for p in known if p.in_stock) / len(known)
        instock_score = 100.0 * instock_ratio
    else:
        instock_score = 50.0

    # Issue #291: many menus list only in-stock products and do not mark the
    # rest. When the cohort-wide in-stock signal is
    # structurally flat (every menu sits at 100%), Menu Sync Hygiene
    # can't actually differentiate anyone and the false 'in-stock 100%'
    # reads as a hygiene clean bill that masks the missing data. Detect
    # the flat-signal case and fall back to recency-only so the
    # dimension neither rewards nor punishes operators for a signal
    # we don't have.
    instock_signal_unavailable = _instock_signal_is_flat(menu, cohort)
    if instock_signal_unavailable:
        raw = recency_score
    else:
        raw = 0.6 * recency_score + 0.4 * instock_score
    return DimensionResult(
        dimension=DIMENSION,
        raw_score=raw,
        evidence={
            'age_hours': round(age_hours, 1) if age_hours is not None else None,
            'instock_ratio': round(instock_ratio, 3) if instock_ratio is not None else None,
            'recency_score': recency_score,
            'instock_score': instock_score,
            # Issue #291: surface the suppressed-signal state so the FE
            # can render the 'Menu sync signal unavailable' caveat and
            # the improvement-card generator knows to skip the
            # 7-day stock-out alert rec until we have real data.
            'instock_signal_unavailable': instock_signal_unavailable,
        },
    )


def _instock_signal_is_flat(
    menu: NormalizedMenu,
    cohort: list[NormalizedMenu],
) -> bool:
    """Issue #291: True when every menu in scope (home + cohort) reports
    an in-stock ratio that is identically 1.0 (or has no in_stock
    coverage at all). That's the signature of a default value rather
    than a real OOS signal - real live menus virtually always carry at
    least a handful of OOS SKUs across a meaningful cohort.

    Conservative: requires at least 2 menus to declare 'flat'. A single
    100% menu is just one healthy store, not a structural gap.
    """
    all_menus = [menu, *cohort]
    if len(all_menus) < 2:
        return False
    for m in all_menus:
        known = [p for p in m.products if p.in_stock is not None]
        if not known:
            # No in_stock data at all is also a structurally-missing
            # signal - keep the flat-detection consistent.
            continue
        ratio = sum(1 for p in known if p.in_stock) / len(known)
        if ratio < 1.0:
            return False
    return True
