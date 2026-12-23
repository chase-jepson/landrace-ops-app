"""Dataclass contracts for the Phase 32 scoring engine.

All dataclasses are frozen so they can be safely passed across scoring dimensions
without risk of mutation. Product tuples (not lists) preserve the frozen guarantee.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime


@dataclass(frozen=True)
class NormalizedProduct:
    id: str | None
    name: str
    brand: str | None
    category: str  # flower | edible | vape | concentrate | preroll | tincture | topical | accessory | other
    size: str | None  # canonical: '3.5g', '1g', '100mg', '10pk', etc
    price_cents: int | None
    thc_pct: float | None
    description: str | None
    image_url: str | None
    in_stock: bool | None


@dataclass(frozen=True)
class NormalizedMenu:
    dispensary_id: str
    source: str  # where the menu came from; 'csv' today
    read_at: datetime
    products: tuple[NormalizedProduct, ...]
    last_menu_update_at: datetime | None = None  # freshness signal, if known


@dataclass(frozen=True)
class DimensionResult:
    dimension: str
    raw_score: float  # 0-100 before cohort normalization
    evidence: dict  # jsonb-serializable


@dataclass(frozen=True)
class CompetitorScore:
    """Per-competitor score for the leaderboard view (issue #50).

    `dimensions_normalized` is the same z-score-normalized 0-100 mapping
    we surface for the home dispensary, so the leaderboard can show a
    real comparable overall_score per competitor instead of a placeholder.
    """
    dispensary_id: str
    overall_score: float
    dimensions_normalized: dict[str, float]
    product_count: int


@dataclass(frozen=True)
class CohortStats:
    """Issue #340: per-dimension raw-score distribution across the cohort.

    Surfaces the math that drives z-score normalization so operators
    (and reviewers) can see why a given raw score maps to its
    normalized value. Independent of the score itself - the rubric
    behaviour is unchanged.
    """
    raws: tuple[float, ...]  # every cohort menu's raw score, home included
    home_raw: float
    home_normalized: float
    mean: float
    stdev: float
    minimum: float
    maximum: float
    median: float
    sample_size: int


@dataclass(frozen=True)
class EngineResult:
    rubric_version: str
    dimensions: tuple[DimensionResult, ...]  # 8 entries
    normalized: dict[str, float]  # dimension -> 0..100 after z-score normalization
    overall_score: float  # weighted sum of normalized
    competitor_scores: tuple[CompetitorScore, ...] = ()  # one per cohort menu
    # Issue #340: per-dimension cohort stats for transparency. Empty
    # dict on the std-zero / single-menu fallback path. Field is
    # optional with a default so legacy callers don't break.
    cohort_stats: dict[str, CohortStats] = field(default_factory=dict)
