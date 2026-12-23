"""Phase 28 C2 public read contract (D-24 through D-28, D-17 envelope, D-25 leak rules).

Authored per Plan 28-01 Task 1b. Decisions locked in CONTEXT.md:

- D-24 — ProductOut uses FLAT scalar FK pairs (brand_id + brand_name,
  category_id + category_name, etc.), NOT nested BrandSummary/CategorySummary
  objects. API clients expect flat keys.
- D-25 — internal columns (product_attribute_joins.source, raw timestamps) MUST NOT leak. All entity models
  use ConfigDict(extra='forbid') so any unknown key raises ValidationError.
- D-17 — pagination envelope: {data: [...], next_cursor, has_more, total|null}

Any ambiguity that arises later is resolved by the decision IDs above — do NOT
amend this file to loosen extra='forbid' or add nested shapes without a new
decision in CONTEXT.md.
"""
from pydantic import BaseModel, ConfigDict, Field


# --- Component shapes --------------------------------------------------------


class AttributeOut(BaseModel):
    """Attribute payload joined onto products/strains.

    `category` mirrors `attribute_categories.name` (e.g., 'Effects', 'Flavors').
    """
    model_config = ConfigDict(extra='forbid')
    name: str
    category: str


class TerpeneOut(BaseModel):
    """Terpene payload joined onto strains. `percentage` is nullable — many
    strain rows lack lab-verified terpene breakdowns.
    """
    model_config = ConfigDict(extra='forbid')
    name: str
    percentage: float | None = None


class DayHours(BaseModel):
    """One day's hours inside DispensaryOut.hours (keyed by day-of-week string)."""
    model_config = ConfigDict(extra='forbid')
    open: str | None = None
    close: str | None = None


# --- Entity shapes (D-24..D-28) ---------------------------------------------


class ProductOut(BaseModel):
    """D-24 FLAT product payload.

    CONTEXT.md D-24 defines the contract as scalar `brand_id + brand_name`
    pairs — NOT nested objects like `{brand: {id, name}}`. Clients
    depend on flat keys. Do NOT introduce BrandSummary /
    CategorySummary / SubcategorySummary / ClassificationSummary without a
    new CONTEXT.md decision that supersedes D-24.
    """
    model_config = ConfigDict(extra='forbid')

    id: str
    name: str
    description: str | None = None
    image_url: str | None = None
    amount: str | None = None
    uom: str | None = None

    # D-24: flat FK pairs (id + name), no nested objects
    brand_id: str | None = None
    brand_name: str | None = None
    strain_id: str | None = None
    strain_name: str | None = None
    category_id: str | None = None
    category_name: str | None = None
    subcategory_id: str | None = None
    subcategory_name: str | None = None
    classification_id: str | None = None
    classification_name: str | None = None

    # Joined multi-values
    attributes: list[AttributeOut] = Field(default_factory=list)
    cannabinoids: list[str] = Field(default_factory=list)
    concentrate_types: list[str] = Field(default_factory=list)


class ProductDetailOut(ProductOut):
    """Detail payload for GET /api/products/{id}.

    Superset of ProductOut: same flat FK pairs and enrichment lists, plus
    strain-level fields (description, breeder, terpene names) joined in
    server-side. Separate schema to keep ProductOut, the frozen
    contract, untouched.
    """
    model_config = ConfigDict(extra='forbid')

    strain_description: str | None = None
    breeder_name: str | None = None
    terpenes: list[str] = Field(default_factory=list)


class BrandOut(BaseModel):
    """D-26 brand payload."""
    model_config = ConfigDict(extra='forbid')

    id: str
    name: str
    description: str | None = None
    website: str | None = None
    is_mso: bool = False
    parent_brand_id: str | None = None
    parent_name: str | None = None
    logo_url: str | None = None


class StrainOut(BaseModel):
    """D-27 strain payload."""
    model_config = ConfigDict(extra='forbid')

    id: str
    name: str
    description: str | None = None
    classification_name: str | None = None
    breeder_name: str | None = None
    terpenes: list[TerpeneOut] = Field(default_factory=list)
    attributes: list[AttributeOut] = Field(default_factory=list)


class DispensaryOut(BaseModel):
    """D-28 dispensary payload.

    `hours` is a map keyed by day-of-week short code ('mon', 'tue', ...) to
    DayHours. Missing days are implicitly closed.

    2026-04-29 security followup: email and payment_methods removed from
    the public payload. Both columns still exist on the row in Postgres
    but neither is surfaced through any API surface (PostgREST blocked
    via column GRANT, FastAPI no longer selects them).
    """
    model_config = ConfigDict(extra='forbid')

    id: str
    name: str
    type: str | None = None
    license_type: str | None = None
    address: str | None = None
    city: str | None = None
    state: str | None = None
    zip_code: str | None = None
    phone: str | None = None
    website: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    services: list[str] = Field(default_factory=list)
    hours: dict[str, DayHours] = Field(default_factory=dict)


# --- D-17 paginated envelopes ------------------------------------------------


class PaginatedProducts(BaseModel):
    """D-17 pagination envelope for product lists.

    `total` is int | None — routes MAY return None for unfiltered queries on
    a large products table to avoid a second COUNT(*) round-trip.
    """
    model_config = ConfigDict(extra='forbid')
    data: list[ProductOut]
    next_cursor: str | None = None
    has_more: bool
    total: int | None = None


class PaginatedBrands(BaseModel):
    model_config = ConfigDict(extra='forbid')
    data: list[BrandOut]
    next_cursor: str | None = None
    has_more: bool
    total: int | None = None


class PaginatedStrains(BaseModel):
    model_config = ConfigDict(extra='forbid')
    data: list[StrainOut]
    next_cursor: str | None = None
    has_more: bool
    total: int | None = None


class PaginatedDispensaries(BaseModel):
    model_config = ConfigDict(extra='forbid')
    data: list[DispensaryOut]
    next_cursor: str | None = None
    has_more: bool
    total: int | None = None


# --- Reference guides (D-18) -------------------------------------------------


class ReferenceGuideSummary(BaseModel):
    """List-view row for /api/reference-guides.

    Plan 29-13: `section` lets the frontend group subdirectory content
    (cross-retail / cross-delivery / training) separately from the
    hand-curated top-level section map. Top-level guides leave it None.
    """
    model_config = ConfigDict(extra='forbid')
    slug: str
    title: str
    description: str | None = None
    section: str | None = None


class ReferenceGuideDetail(BaseModel):
    """Single-article response for /api/reference-guides/:slug — Markdown body."""
    model_config = ConfigDict(extra='forbid')
    slug: str
    title: str
    markdown: str


# --- Packets (D-19 / D-20) ---------------------------------------------------


class PacketSummary(BaseModel):
    """Manifest row for /api/packets."""
    model_config = ConfigDict(extra='forbid')
    slug: str
    title: str
    description: str
    file_count: int


# --- Homepage stats ----------------------------------------------------------


class HomepageStats(BaseModel):
    """Top-line counts shown on the landing page hero.

    Served live + cached on the web side. `brands` and `dispensary_states`
    exist for upcoming Phase 30 homepage visual updates but are safe to
    render today.
    """
    model_config = ConfigDict(extra='forbid')
    products: int
    brands: int
    dispensaries: int
    dispensary_states: int
