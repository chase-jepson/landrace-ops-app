"""Pydantic request/response models for /api/compare/* (Plan 32-07).

Shapes:
  - HomeSearchResult — row shape for GET /api/compare/home-search
  - IngestDispensaryRequest/IngestMenuResponse — POST /api/compare/ingest/dispensary
  - CreateRunRequest/CreateRunResponse — POST /api/compare/runs
  - RunStatusResponse — GET /api/compare/runs/{id}
  - DimensionBreakdown + ReportPayload — GET /api/compare/runs/{id}/report

"""
from __future__ import annotations

from pydantic import BaseModel, EmailStr, Field


class HomeSearchResult(BaseModel):
    id: str
    name: str
    city: str | None = None
    state: str | None = None
    latitude: float | None = None
    longitude: float | None = None


class IngestMenuResponse(BaseModel):
    parse_id: str
    product_count: int


class IngestDispensaryRequest(BaseModel):
    """The client picks a dispensary by id from the typeahead. The server reads
    menu_url from the dispensaries row, so the client never sends a path."""
    dispensary_id: str = Field(min_length=1, max_length=64)


class CreateRunRequest(BaseModel):
    home_dispensary_id: str
    parse_id: str
    email: EmailStr


class CreateRunResponse(BaseModel):
    run_id: str
    status: str  # 'pending' | 'paid'
    checkout_url: str | None = None


class RunStatusResponse(BaseModel):
    run_id: str
    status: str
    step: str | None = None
    competitors_completed: int = 0
    total_competitors: int = 0
    eta_seconds: int | None = None
    is_paid: bool = False
    teaser: dict | None = None
    report_url: str | None = None


class DimensionBreakdown(BaseModel):
    dimension: str
    score: float
    weight: float
    evidence: dict = Field(default_factory=dict)
    # Iter 39: cohort context per dim so the UI can show "you 67 vs cohort
    # median 55, top performer Example Store at 78".
    cohort_median: float | None = None
    top_performer: dict | None = None


class HomeStoreInfo(BaseModel):
    id: str
    name: str
    city: str = ''
    state: str = ''


class ReportPayload(BaseModel):
    run_id: str
    run_status: str = 'completed'
    tier: str = 'free'
    rubric_version: str
    created_at: str = ''
    completed_at: str = ''
    home_store: HomeStoreInfo
    overall_score: float
    # Cohort stats — populated once Phase 32.1 lands competitor scoring.
    cohort_median: float = 0.0
    rank: int = 1
    cohort_size: int = 0
    leaderboard: list[dict] = Field(default_factory=list)
    dimensions: list[DimensionBreakdown]
    # `improvements` replaces `improvement_cards` (Phase 32 FE contract).
    improvements: list[dict] = Field(default_factory=list)
    # Issue #46-#51 follow-on: detailed home + cohort stats so the UI can
    # render category-level comparisons without re-querying the menu blobs.
    home_summary: dict = Field(default_factory=dict)
    cohort_summary: dict = Field(default_factory=dict)
    # Iter 36: top-of-report headline insights (catalog size, pricing posture,
    # rank). Each is { kind, tone, headline, detail }.
    headline_insights: list[dict] = Field(default_factory=list)
    # Issue #132: per-category Good/Better/Best assortment coverage. Each
    # row matches the shape returned by api/services/scoring/assortment.py
    # (category, unit_label, sample_size, sufficient_sample, thresholds,
    # home_counts, cohort_counts, missing_tiers).
    assortment_coverage: list[dict] = Field(default_factory=list)
    # Iter 64: additive insight panels (THC-pricing curve, price-ladder
    # gaps, concentrate format coverage matrix, inflated-THC QA flags).
    # Shape matches api/services/scoring/extras.py::build_extras.
    extras: dict = Field(default_factory=dict)
    # PR 4.1 (#156, #209): market-maturity tier from api/services/market_tier.py,
    # keyed off the home dispensary's state. Drives the report-cover
    # callout ("NJ is an Emerging market...") plus tier-aware caveats on
    # the pricing recommendation cards. ``tier='unknown'`` means the
    # state is not in the canonical map, in which case the FE suppresses
    # the callout entirely.
    market_context: dict = Field(default_factory=dict)
    # PR 5.1d (#219): home store's positioning chassis classification.
    # See api/services/scoring/positioning.py for the shape. Empty dict
    # when chassis couldn't be classified (no cohort, tiny sample).
    positioning_chassis: dict = Field(default_factory=dict)
    # PR 5.1d (#234): bench-absorption note shown below the top-3
    # actions block in the Summary tab. None when the action plan
    # sits below the 60-hour focused-work floor.
    bench_absorption_note: str | None = None
    effort_hours_total: int = 0
    # PR 5.5 (#254): cannabis-industry buying-calendar context. Anchors
    # the action plan to the operator's current calendar position
    # (4/20 / 7/10 / Croptober / Green Wednesday) so multi-week cards
    # don't land inside upcoming commitment windows. None on legacy
    # reports that predate the field.
    calendar_context: dict | None = None
    # Eager PDF render: populated once the post-completion render task
    # uploads the PDF to R2. When set, the Download Report button can
    # resolve to a real <a download> instead of paying the synchronous
    # render. None means the render hasn't landed (or this is an old
    # run from before the eager-render feature shipped).
    pdf_url: str | None = None
    # Issue #285: when the home menu has fewer than
    # MIN_SKUS_FOR_REPORT (25) SKUs the executor short-circuits scoring
    # and writes a sentinel payload with menu_status='empty_menu'. The
    # FE renders an actionable "menu not detected" panel in place of the
    # scored UI.
    menu_status: str | None = None
    home_product_count: int | None = None
