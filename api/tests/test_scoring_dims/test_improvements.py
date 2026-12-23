"""Tests for the improvement_cards engine (issue #51)."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest

from api.services.scoring.engine import run as score_run
from api.services.scoring.improvements import (
    _breadth_card,
    _freshness_card,
    _merchandising_card,
    _pricing_card,
    generate_cards,
)
from api.services.scoring.types import NormalizedMenu, NormalizedProduct


def _menu(
    *,
    dispensary_id: str,
    n_products: int,
    has_size: bool = True,
    has_brand: bool = True,
    has_description: bool = True,
    has_image: bool = True,
    has_thc: bool = True,
    categories: tuple[str, ...] = ('flower', 'vape', 'edible', 'concentrate', 'preroll'),
    brand_pool: tuple[str, ...] = ('Examplevape', 'Example Banner', 'Sample Prerolls', 'Sample Edibles'),
) -> NormalizedMenu:
    products = []
    for i in range(n_products):
        cat = categories[i % len(categories)]
        products.append(
            NormalizedProduct(
                id=f'{dispensary_id}-p{i}',
                name=f'Product {i}',
                brand=brand_pool[i % len(brand_pool)] if has_brand else None,
                category=cat,
                size='3.5g' if has_size else None,
                price_cents=3500 + (i % 10) * 100,
                thc_pct=22.0 if has_thc else None,
                description=(
                    'Sativa-leaning hybrid with citrus notes and uplifting effects. '
                    'Lab tested 22% THC. Strain genetics: Blue Dream cross.'
                ) if has_description else None,
                image_url='https://x/p.png' if has_image else None,
                in_stock=True,
            )
        )
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


@pytest.fixture
def cohort():
    """Healthy 5-store cohort. Used as the baseline a struggling home compares to."""
    return [
        _menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)
    ]


def test_generates_card_when_metadata_is_missing(cohort):
    home = _menu(dispensary_id='home', n_products=60, has_size=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    assert any(
        c['dimension'] == 'metadata_completeness' and 'weight' in c['title'].lower()
        for c in cards
    )


def test_generates_card_when_descriptions_missing(cohort):
    home = _menu(dispensary_id='home', n_products=60, has_description=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    assert any(
        c['dimension'] == 'content_quality' and 'description' in c['title'].lower()
        for c in cards
    )


def test_generates_card_when_brand_gap(cohort):
    """Cohort has Examplevape/Example Banner/Sample Prerolls/Sample Edibles in every menu; home has none."""
    home = _menu(dispensary_id='home', n_products=60, brand_pool=('NoName',))
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    # Either merchandising card OR brands-listed in the action.
    assert any(c['dimension'] == 'merchandising' for c in cards)


def test_emits_maintain_cards_when_home_outperforms_cohort():
    """Healthy home + thin cohort should still get cards.

    Iter 34: shifted from "no cards on parity" to "maintain/widen-the-lead"
    cards. The user pays for a report that always tells them what to do
    next, even when they're already leading.
    """
    home = _menu(dispensary_id='home', n_products=200)
    cohort_lite = [_menu(dispensary_id=f'c{i}', n_products=60) for i in range(3)]
    er = score_run(home, cohort_lite)
    cards = generate_cards(er, home, cohort_lite)
    # At least 5 cards (out of 8 dimensions); capped at 7 by the trim step.
    assert 5 <= len(cards) <= 7
    # All maintain cards are LOW severity (impact = 0.5 < 1.5 medium threshold).
    severities = {c['severity'] for c in cards}
    assert 'low' in severities


def test_cards_sorted_by_estimated_impact_desc(cohort):
    home = _menu(
        dispensary_id='home',
        n_products=60,
        has_size=False,
        has_description=False,
        has_image=False,
        has_thc=False,
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    impacts = [c['estimated_impact'] for c in cards]
    assert impacts == sorted(impacts, reverse=True)


# ---------------------------------------------------------------------------
# PR 2.4 (#179): Flower 3.5g missing-mid card hoists into Top 3.
# ---------------------------------------------------------------------------


def _flower_priced(*, dispensary_id: str, prices_by_size: dict[str, list[int]]) -> NormalizedMenu:
    """Build a flower-only menu with explicit prices per size for tier-band tests."""
    products: list[NormalizedProduct] = []
    pi = 0
    for size, prices in prices_by_size.items():
        for price in prices:
            products.append(
                NormalizedProduct(
                    id=f'{dispensary_id}-p{pi}',
                    name=f'Flower {pi}',
                    brand='Examplevape',
                    category='flower',
                    size=size,
                    price_cents=price,
                    thc_pct=22.0,
                    description='Sativa-leaning hybrid with citrus notes.',
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def test_flower_3_5g_missing_mid_emits_high_impact_card():
    """PR 2.4 (#179): Flower 3.5g missing-mid is a five-alarm finding that
    must surface as a high-impact card so it bubbles to Top 3."""
    cohort_prices = (
        list(range(2000, 3001, 100))
        + list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
    )
    cohort = [
        _flower_priced(
            dispensary_id=f'c{i}',
            prices_by_size={'3.5g': cohort_prices},
        )
        for i in range(3)
    ]
    # Home: value + top SKUs only on 3.5g, NO mid - the smoking-gun gap.
    home = _flower_priced(
        dispensary_id='home',
        prices_by_size={
            '3.5g': [2400, 2600, 2800, 6000, 6200, 6400],
        },
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    flower_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier flower' in c['title'].lower()
    ]
    assert len(flower_cards) == 1, f'expected 1 flower mid card, got {len(flower_cards)}: {[c["title"] for c in cards]}'
    card = flower_cards[0]
    # Impact must clear the medium threshold so it sorts into Top 3.
    assert card['estimated_impact'] >= 1.5
    assert card['severity'] == 'high'


def test_flower_3_5g_not_carried_does_not_emit_mid_card():
    """PR 2.4 (#223 + #179): when the home doesn't carry 3.5g flower at all
    (not_carried verdict), DON'T fire the missing-mid card. The store made a
    deliberate choice; suggesting they 'add mid-tier' is wrong guidance."""
    cohort_prices = (
        list(range(2000, 3001, 100))
        + list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
    )
    cohort = [
        _flower_priced(
            dispensary_id=f'c{i}',
            prices_by_size={'3.5g': cohort_prices},
        )
        for i in range(3)
    ]
    # Home: only carries 1g flower; nothing at 3.5g.
    home = _flower_priced(
        dispensary_id='home',
        prices_by_size={'1g': [1500, 1700, 1900]},
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    flower_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier flower' in c['title'].lower()
    ]
    assert flower_cards == []


def test_flower_7g_missing_mid_does_not_emit_3_5g_card():
    """The hoisted card is intentionally Flower 3.5g specific because that's
    the highest-volume basket. A 7g gap is real but not the same priority."""
    cohort_prices_7g = (
        list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
        + list(range(7500, 8501, 100))
    )
    # Cohort also carries 3.5g cleanly so home's 3.5g basket is healthy.
    cohort_prices_3_5g = (
        list(range(2000, 3001, 100))
        + list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
    )
    cohort = [
        _flower_priced(
            dispensary_id=f'c{i}',
            prices_by_size={
                '3.5g': cohort_prices_3_5g,
                '7g': cohort_prices_7g,
            },
        )
        for i in range(3)
    ]
    home = _flower_priced(
        dispensary_id='home',
        prices_by_size={
            '3.5g': [2400, 3700, 4000, 6000],  # healthy across all 3 bands
            '7g': [3700, 8000],  # missing mid on 7g but we don't fire for that
        },
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    flower_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier flower' in c['title'].lower()
    ]
    assert flower_cards == []


def test_card_shape(cohort):
    home = _menu(dispensary_id='home', n_products=60, has_size=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    assert cards
    card = cards[0]
    for key in ('dimension', 'title', 'observation', 'action',
                'estimated_impact', 'severity'):
        assert key in card
    assert card['severity'] in ('high', 'medium', 'low')
    assert isinstance(card['estimated_impact'], float)


# ---------------------------------------------------------------------------
# PR 1.4 (#178, #224): pricing-rec copy reframe.
#
# The previous copy assumed every operator wants to land on the cohort median.
# Some shops are deliberately positioned as value (intentionally below median)
# or premium (intentionally above). The copy must acknowledge this positioning
# chassis instead of treating every divergence as a problem to fix.
# ---------------------------------------------------------------------------


def _priced_menu(
    *,
    dispensary_id: str,
    category_prices_cents: dict[str, int],
    products_per_category: int = 30,
) -> NormalizedMenu:
    """Build a menu where every product in a given category is priced uniformly.

    Triggers the per-category mean comparison in ``_pricing_card`` cleanly.
    """
    products = []
    pi = 0
    for cat, price in category_prices_cents.items():
        for _ in range(products_per_category):
            products.append(
                NormalizedProduct(
                    id=f'{dispensary_id}-p{pi}',
                    name=f'Product {pi}',
                    brand='Examplevape',
                    category=cat,
                    size='3.5g',
                    price_cents=price,
                    thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and uplifting '
                        'effects. Lab tested 22% THC. Strain genetics: Blue '
                        'Dream cross.'
                    ),
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def _pricing_card_from(home, cohort) -> dict:
    """Call ``_pricing_card`` directly so the trim-to-top-7 step in
    ``generate_cards`` can't drop the card we're trying to assert on when
    every dimension ties at the maintain-impact floor."""
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, score in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(score)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    card = _pricing_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )
    assert card, 'expected a pricing_competitiveness card'
    return card


def test_under_priced_card_acknowledges_intentional_value_chassis():
    """#178: under-priced rec must acknowledge intentional positioning.

    Operators positioned as 'value' deliberately underprice. The card must
    not assert "leaving margin on the table" without the "if intentional,
    leave it" caveat.
    """
    # Home priced ~30% below cohort on flower; only one over/under category
    # so the single-category "lift" branch fires.
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 5000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 3500, 'vape': 6000, 'edible': 3000},
    )

    card = _pricing_card_from(home, cohort)

    title = card['title']
    observation = card['observation']
    full = f'{title} {observation}'.lower()
    # Headline frames as a question about intent, not a directive to lift.
    assert 'intentional' in title.lower() or 'oversight' in title.lower(), (
        f'expected title to question intent, got: {title!r}'
    )
    # Observation must mention value-position chassis.
    assert 'value-position chassis' in full or 'value position chassis' in full, (
        f'expected positioning-chassis language, got observation: {observation!r}'
    )


def test_under_priced_card_does_not_assert_margin_loss_without_caveat():
    """#178: 'leaving margin on the table' must be conditioned, not asserted."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 5000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 3500, 'vape': 6000, 'edible': 3000},
    )

    card = _pricing_card_from(home, cohort)
    obs = card['observation'].lower()

    if 'leaving margin on the table' in obs:
        # Must be qualified by an "if intentional, leave it" style caveat.
        assert (
            'if this is a deliberate' in obs
            or 'if intentional' in obs
            or 'intentional value-position' in obs
            or 'leave it' in obs
        ), (
            f'observation asserts margin loss without intent caveat: '
            f'{card["observation"]!r}'
        )


def test_over_priced_card_avoids_blanket_markdown_language():
    """#224: single over-priced category must NOT recommend blanket markdowns.

    The action should mention identifying slow movers individually and call
    out top GMROI / highest-margin SKUs as ones to protect, not reprice.
    """
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )

    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()
    title = card['title'].lower()

    # No "back toward median" / "to land near cohort median" blanket-markdown
    # phrasing in the rewritten copy.
    assert 'back toward the cohort median' not in title, (
        f'title still uses blanket-markdown framing: {card["title"]!r}'
    )
    assert 'land near cohort median' not in action, (
        f'action still recommends blanket markdown: {card["action"]!r}'
    )
    # Must reference menu-engineering nuance: GMROI or highest-margin SKUs or
    # individual slow movers.
    assert (
        'gmroi' in action
        or 'highest-margin' in action
        or 'individually' in action
        or 'slow movers' in action
    ), (
        f'expected GMROI / highest-margin / individually / slow-movers '
        f'language, got: {card["action"]!r}'
    )


def test_over_priced_card_acknowledges_intentional_premium_positioning():
    """#178: over-priced rec must acknowledge premium positioning as valid."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )

    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()

    assert 'intentional positioning' in action or 'leave it alone' in action, (
        f'expected premium-positioning acknowledgement, got: '
        f'{card["action"]!r}'
    )


# ---------------------------------------------------------------------------
# PR 1.5 (#263): breadth-card title grammar.
# Old copy: "Add a {category} category to round out your catalog" produced
# "Add a accessory category..." for vowel-leading categories. The fix
# rewrites the title as "Stock {category} ..." so it reads naturally for
# every category name regardless of leading vowel/consonant.
# ---------------------------------------------------------------------------


def test_breadth_card_title_handles_vowel_leading_category(cohort):
    """#263: breadth card must not produce 'a accessory' / 'a edible' / etc.

    PR 5.1a: the home menu must NOT trip the new narrow-and-deep gate
    (brand_count < 30 AND median_skus_per_brand >= 5) or the missing-
    category branch is suppressed. Use a wider brand pool so brand_count
    pushes past the Focused threshold while still missing accessory.
    """
    # Strip the 'accessory' category from the home menu so the breadth card
    # surfaces it as missing. The cohort fixture defaults to flower/vape/
    # edible/concentrate/preroll, so we add 'accessory' to the cohort
    # explicitly to prove the missing-category branch fires for it. Use
    # diverse accessory coverage across cohort menus so the outlier-
    # dominance gate doesn't trip either.
    cohort_with_accessory = [
        _menu(
            dispensary_id=f'c{i}',
            n_products=80,
            categories=('flower', 'vape', 'edible', 'concentrate',
                        'preroll', 'accessory'),
        )
        for i in range(5)
    ]
    # Home: wide brand pool (40 brands) so brand_count >= 30 and the
    # narrow-and-deep gate does not trip. 80 SKUs across many categories
    # (no accessory) so the missing-category branch picks up accessory.
    wide_brand_pool = tuple(f'HomeBrand{i}' for i in range(40))
    home = _menu(
        dispensary_id='home',
        n_products=80,
        categories=('flower', 'vape', 'edible', 'concentrate', 'preroll'),
        brand_pool=wide_brand_pool,
    )
    er = score_run(home, cohort_with_accessory)
    cards = generate_cards(er, home, cohort_with_accessory)
    breadth = next(
        (c for c in cards if c['dimension'] == 'catalog_breadth'),
        None,
    )
    assert breadth is not None, 'expected a catalog_breadth card'
    title = breadth['title']
    # Negative: the broken phrasing must not ship.
    assert 'add a accessory' not in title.lower(), (
        f'#263 regression: ungrammatical leading article in: {title!r}'
    )
    # Positive: the new copy uses 'Stock' so the sentence reads naturally
    # for any category name (consonant- or vowel-leading).
    assert title.lower().startswith('stock '), (
        f'expected breadth title to start with "Stock", got: {title!r}'
    )


# ---------------------------------------------------------------------------
# PR 2.3 (#165): freshness card suppression when subscores are already
# saturated. Showing a "tighten cadence" card with +0.5 maintain impact when
# the home already has recency=100 and instock=100 is misleading - the
# operator can't act on it.
# ---------------------------------------------------------------------------


def _fresh_menu(dispensary_id: str, n_products: int = 60) -> NormalizedMenu:
    """Build a just-updated, fully in-stock menu so recency_score=100 and
    instock_score=100 in the freshness rubric."""
    products = [
        NormalizedProduct(
            id=f'{dispensary_id}-p{i}',
            name=f'Product {i}',
            brand='Examplevape',
            category='flower',
            size='3.5g',
            price_cents=4500,
            thc_pct=22.0,
            description='Sativa-leaning hybrid with citrus notes.',
            image_url='https://x/p.png',
            in_stock=True,
        )
        for i in range(n_products)
    ]
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
        last_menu_update_at=datetime.now(timezone.utc),
    )


def test_freshness_card_suppressed_when_subscores_already_saturated():
    """#165: when recency_score and instock_score are both >=90, the
    freshness card is not generated. Operators can't act on a "tighten
    cadence" recommendation if their cadence is already tight."""
    home = _fresh_menu(dispensary_id='home', n_products=80)
    cohort = [_fresh_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, sc in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(sc)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    card = _freshness_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )
    assert card is None, (
        f'expected freshness card to be suppressed when subscores are '
        f'saturated, got {card}'
    )


# ---------------------------------------------------------------------------
# PR 4.1 (#156): tier-aware caveats on the pricing recommendation.
#
# The base copy assumes a mature market. In emerging/new markets the cohort
# median itself is moving as supply expands; the card should acknowledge the
# trajectory. In saturated markets the floor matters more than median chase.
# ---------------------------------------------------------------------------


def _pricing_card_from_with_tier(home, cohort, *, market_tier: str) -> dict:
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, sc in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(sc)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    card = _pricing_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
        market_tier=market_tier,
    )
    assert card, 'expected a pricing_competitiveness card'
    return card


def test_pricing_card_emerging_market_appends_trajectory_caveat():
    """#156: in emerging markets the median itself is moving; the action
    must acknowledge trajectory rather than today's number."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )
    card = _pricing_card_from_with_tier(home, cohort, market_tier='emerging')
    action = card['action'].lower()
    assert 'trajectory' in action, (
        f'expected emerging-market trajectory caveat, got: {card["action"]!r}'
    )


def test_pricing_card_saturated_market_appends_floors_caveat():
    """#156: in saturated markets the floor matters more than median chase."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )
    card = _pricing_card_from_with_tier(home, cohort, market_tier='saturated')
    action = card['action'].lower()
    assert 'floors matter more' in action or 'floors matter' in action, (
        f'expected saturated-market floors caveat, got: {card["action"]!r}'
    )


def test_pricing_card_unknown_tier_omits_caveat():
    """Default behavior: no caveat when the tier is unknown or omitted."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )
    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()
    assert 'trajectory' not in action
    assert 'floors matter' not in action


# ---------------------------------------------------------------------------
# PR 4.3: "Pick up 5 brands your competitors all carry" gating + reframe.
#
# Closes #155, #172, #177, #191, #196, #199, #231. The card now suppresses
# itself when the home is over-assorted, intentionally Focused (narrow-
# and-deep), or sub-scale relative to the cohort, and the rewritten action
# is a Buyer-walk theme - not a procurement directive - that names the
# "fund every add with a cut" rule explicitly.
# ---------------------------------------------------------------------------


def _menu_with_brands(
    *,
    dispensary_id: str,
    brand_skus: dict[str, int],
) -> NormalizedMenu:
    """Build a menu where brand_skus maps brand name -> SKU count.

    Lets each test dial brand_count, median_skus_per_brand, and
    product_count independently so the gating gates can be exercised
    in isolation.
    """
    products: list[NormalizedProduct] = []
    pi = 0
    for brand, count in brand_skus.items():
        for _ in range(count):
            products.append(
                NormalizedProduct(
                    id=f'{dispensary_id}-p{pi}',
                    name=f'Product {pi}',
                    brand=brand,
                    category='flower',
                    size='3.5g',
                    price_cents=4500,
                    thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and '
                        'uplifting effects. Lab tested 22% THC.'
                    ),
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def _merch_card(home: NormalizedMenu, cohort: list[NormalizedMenu]) -> dict:
    """Call _merchandising_card directly, bypassing the top-7 trim."""
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, sc in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(sc)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    card = _merchandising_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )
    assert card, 'expected a merchandising card'
    return card


_DEFAULT_COHORT_MAJORITY_BRANDS: tuple[str, ...] = (
    'Examplevape', 'Example Banner', 'Sample Prerolls', 'Sample Edibles', 'Heavy Hitters',
)

# Per-cohort-menu filler brands let us inflate cohort median brand_count
# without polluting the missing-brand list (each filler is unique to its
# menu so it appears in only 1/N menus, well below the 60% threshold).


def _cohort_with_majority_brands(
    *,
    n_menus: int = 5,
    cohort_majority_brands: tuple[str, ...] = _DEFAULT_COHORT_MAJORITY_BRANDS,
    skus_per_brand: int = 6,
    filler_brands_per_menu: int = 0,
    filler_skus_per_brand: int = 1,
) -> list[NormalizedMenu]:
    """Build a cohort where every menu carries the same majority brands so
    each majority brand sits in 100% of the cohort (well above the 60%
    gate). ``filler_brands_per_menu`` adds menu-unique fillers so the
    cohort median brand_count goes up without inflating cohort carriage
    on any individual brand."""
    cohort: list[NormalizedMenu] = []
    for i in range(n_menus):
        brand_skus: dict[str, int] = {
            b: skus_per_brand for b in cohort_majority_brands
        }
        for f in range(filler_brands_per_menu):
            brand_skus[f'Filler-c{i}-{f}'] = filler_skus_per_brand
        cohort.append(
            _menu_with_brands(dispensary_id=f'c{i}', brand_skus=brand_skus)
        )
    return cohort


def test_merchandising_card_suppressed_when_home_over_assorted():
    """#155: an over-assorted store (50 brands vs cohort median ~5) should
    NOT be told to "pick up 5 more brands" - it needs rationalization.
    Falls through to the maintain branch instead."""
    cohort = _cohort_with_majority_brands(n_menus=5, skus_per_brand=6)
    # Home: 50 brands × 1 SKU each = wildly over-assorted shelf. Note that
    # brand_count (50) >= cohort_median_brands (5) + 5 = 10, gate 2 trips.
    home_brands = {f'OverBrand{i}': 1 for i in range(50)}
    # Add the cohort majority brands too so missing_brands list is non-empty
    # only if we DON'T add them. We DO want to assert the suppression fires
    # even when missing brands exist, so leave a couple of cohort brands out.
    home = _menu_with_brands(dispensary_id='home', brand_skus=home_brands)

    card = _merch_card(home, cohort)
    title = card['title'].lower()
    # Maintain-branch title shape: "Maintain N-brand assortment ..."
    assert 'maintain' in title, (
        f'over-assorted home should fall through to maintain branch, got: '
        f'{card["title"]!r}'
    )
    assert 'surface' not in title, (
        f'over-assorted home should NOT get the brand-pickup branch: '
        f'{card["title"]!r}'
    )


def test_merchandising_card_suppressed_when_home_focused_narrow_and_deep():
    """#191, #231: a Focused home (brand_count < 30, median_skus_per_brand
    >= 5) is intentionally narrow-and-deep. Don't recommend brand expansion."""
    cohort = _cohort_with_majority_brands(n_menus=5, skus_per_brand=6)
    # Home: 25 brands × 6.5 median SKUs/brand. Use 13 brands at 6 SKUs and
    # 12 brands at 7 SKUs so the median lands at 6.5. brand_count = 25 < 30
    # and median >= 5 so the Focused gate trips. Use brand names that DON'T
    # overlap the cohort majority so missing_brands is non-empty.
    home_brand_skus: dict[str, int] = {}
    for i in range(13):
        home_brand_skus[f'FocusedHome{i}'] = 6
    for i in range(12):
        home_brand_skus[f'FocusedHome{i + 13}'] = 7
    home = _menu_with_brands(dispensary_id='home', brand_skus=home_brand_skus)

    card = _merch_card(home, cohort)
    title = card['title'].lower()
    assert 'maintain' in title, (
        f'Focused (narrow-and-deep) home should fall through to maintain '
        f'branch, got: {card["title"]!r}'
    )
    assert 'surface' not in title


def test_merchandising_card_suppressed_when_home_subscale():
    """#196: a sub-scale home (product_count in cohort bottom 25%) likely
    has a working capital constraint - more brands won't help.

    Cohort: 5 menus, each with 20 brands × 12 SKUs = 240 products.
    cohort_median_brands = 20. p25 product_count cutoff = 240. Home: 18
    brands × 4 SKUs = 72 products. brand_count=18 < cohort_median(20)+5=25
    so over-assorted gate does NOT trip. median SKUs=4 < 5 so Focused does
    NOT trip. Sub-scale gate DOES trip (72 < 240). This isolates the
    sub-scale check."""
    cohort_brands = tuple(f'CohortBrand{i}' for i in range(20))
    cohort = [
        _menu_with_brands(
            dispensary_id=f'c{i}',
            brand_skus={b: 12 for b in cohort_brands},
        )
        for i in range(5)
    ]
    home_brand_skus: dict[str, int] = {}
    for i in range(18):
        home_brand_skus[f'SubScaleHome{i}'] = 4
    home = _menu_with_brands(dispensary_id='home', brand_skus=home_brand_skus)

    card = _merch_card(home, cohort)
    title = card['title'].lower()
    assert 'maintain' in title, (
        f'sub-scale home should fall through to maintain branch, got: '
        f'{card["title"]!r}'
    )
    assert 'surface' not in title


def _healthy_home_setup() -> tuple[NormalizedMenu, list[NormalizedMenu]]:
    """Mid-pack home that passes ALL gates (not over-assorted, not Focused,
    not sub-scale).

    Cohort: 5 menus, each with 5 cohort-majority brands (12 SKUs each = 60
    SKUs/brand block) + 15 menu-unique filler brands (1 SKU each). Per-menu
    brand_count = 20, product_count = 75. cohort median brand_count = 20.
    p25 product_count cutoff = 75 (the smallest cohort menu's product count
    when there are 5 menus, since idx = max(0, int(5 * 0.25) - 1) = 0).

    Home: 14 brands (none overlap with cohort majority) sized so median
    SKUs/brand stays < 5 to avoid the Focused gate, and product_count is
    above p25 to avoid the sub-scale gate. brand_count=14 < cohort_median
    (20) + 5, so over-assorted gate also clears.
    """
    cohort = _cohort_with_majority_brands(
        n_menus=5,
        skus_per_brand=12,
        filler_brands_per_menu=15,
        filler_skus_per_brand=1,
    )
    # Home: 14 brands. Use 8 brands × 4 SKUs and 6 brands × 8 SKUs so the
    # median of the 14 SKU counts is (4+8)/2 = 6.0 - wait, that trips
    # Focused. Use 8 brands × 4 SKUs and 6 brands × 12 SKUs: sorted
    # [4,4,4,4,4,4,4,4,12,12,12,12,12,12], median of even-length list is
    # mean of two middles = (4+12)/2 = 8.0, still Focused.
    # Pure approach: keep median < 5 by having more low-SKU brands than
    # high-SKU. Use 9 brands × 4 SKUs and 5 brands × 12 SKUs: sorted
    # [4,4,4,4,4,4,4,4,4,12,12,12,12,12], median = (4+12)/2 = 8 (still
    # Focused since two middles in even-length 14-list are positions 7,8
    # which are both...no wait, positions 6,7 in 0-indexed -> values [4, 4]).
    # Recheck: len 14, middles at indices 6 and 7 (0-indexed), values from
    # sorted list [4*9, 12*5] are positions 0-8 = 4 and positions 9-13 =
    # 12. So index 6 = 4, index 7 = 4. median = (4+4)/2 = 4 < 5. Good.
    # Total products = 9*4 + 5*12 = 36 + 60 = 96 >= 75 (p25). Good.
    home_brand_skus: dict[str, int] = {}
    for i in range(9):
        home_brand_skus[f'HomeBrand{i}'] = 4
    for i in range(5):
        home_brand_skus[f'HomeBrand{i + 9}'] = 12
    home = _menu_with_brands(dispensary_id='home', brand_skus=home_brand_skus)
    return home, cohort


def test_merchandising_card_fires_for_healthy_home_with_new_copy():
    """Healthy mid-pack home (not over-assorted, not Focused, not sub-scale)
    should fire the brand-pickup branch with the rewritten copy."""
    home, cohort = _healthy_home_setup()
    card = _merch_card(home, cohort)
    title = card['title'].lower()
    assert 'surface' in title, (
        f'healthy home should get the brand-pickup branch with "Surface" '
        f'in the title, got: {card["title"]!r}'
    )
    observation = card['observation']
    # 60% threshold (not 50%) and the cohort has every majority brand in
    # 100% of menus, so the observation should mention "60%".
    assert '60%' in observation, (
        f'observation should reference the 60% carriage threshold, got: '
        f'{card["observation"]!r}'
    )


def test_merchandising_card_action_names_paired_sku_cut_and_buyer():
    """#172, #177: rewritten action must reference "fund every add with a
    cut" and "paired SKU cut" and frame the recommendation as a Buyer
    theme, not a procurement directive."""
    home, cohort = _healthy_home_setup()
    card = _merch_card(home, cohort)
    action = card['action']
    action_lower = action.lower()
    assert 'paired sku cut' in action_lower, (
        f'action must reference paired SKU cut (#155, #172, #177): {action!r}'
    )
    assert 'fund every add with a cut' in action_lower, (
        f'action must name the "fund every add with a cut" rule: '
        f'{action!r}'
    )
    assert 'buyer' in action_lower, (
        f'action must frame the rec as Buyer territory (#196, #231): '
        f'{action!r}'
    )
    assert 'in-state distribution' in action_lower, (
        f'action must call out state-license / distribution check (#196): '
        f'{action!r}'
    )


def test_merchandising_card_title_uses_surface_not_pick_up():
    """#155, #231: title is reworded to "Surface ... for the Buyer's next
    walk" so it reads as a Manager-flagged theme, not an SKU-level
    procurement directive."""
    home, cohort = _healthy_home_setup()
    card = _merch_card(home, cohort)
    title = card['title']
    assert 'Surface' in title, (
        f'title should start with "Surface", got: {title!r}'
    )
    assert 'Pick up' not in title, (
        f'title should not use the old "Pick up" framing: {title!r}'
    )
    assert "Buyer" in title, (
        f'title should attribute the action to the Buyer role: {title!r}'
    )


def _menu_with_unbranded(
    *,
    dispensary_id: str,
    branded_skus: dict[str, int],
    unbranded_count: int,
) -> NormalizedMenu:
    """Build a menu that carries the named brands AND a block of products
    with no brand at all (brand=None). Lets a test produce the real-world
    shape: broad brand variety, low brand *coverage*."""
    products: list[NormalizedProduct] = []
    pi = 0
    for brand, count in branded_skus.items():
        for _ in range(count):
            products.append(
                NormalizedProduct(
                    id=f'{dispensary_id}-p{pi}', name=f'Product {pi}',
                    brand=brand, category='flower', size='3.5g',
                    price_cents=4500, thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and '
                        'uplifting effects. Lab tested 22% THC.'
                    ),
                    image_url='https://x/p.png', in_stock=True,
                )
            )
            pi += 1
    for _ in range(unbranded_count):
        products.append(
            NormalizedProduct(
                id=f'{dispensary_id}-u{pi}', name=f'Product {pi}',
                brand=None, category='flower', size='3.5g',
                price_cents=4500, thc_pct=22.0,
                description=(
                    'Sativa-leaning hybrid with citrus notes and '
                    'uplifting effects. Lab tested 22% THC.'
                ),
                image_url='https://x/p.png', in_stock=True,
            )
        )
        pi += 1
    return NormalizedMenu(
        dispensary_id=dispensary_id, source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(products),
    )


def test_merchandising_card_flags_unbranded_skus_over_maintain():
    """Issue #351: when the home carries every cohort-majority brand (so the
    brand-pickup branch is skipped) BUT a large share of its products have NO
    brand at all, the card must NOT congratulate the store with the
    'Maintain N-brand assortment / you carry every cohort-majority brand'
    copy. That contradicts the merchandising dimension, which scores
    branded_ratio and ranks the store low. The right card tells them to TAG
    their unbranded SKUs. A store with many brands and many
    unbranded SKUs must not get the 'maintain' card."""
    cohort = _cohort_with_majority_brands()
    # Home carries all 5 cohort-majority brands (no missing brands -> the
    # brand-pickup branch is skipped) but 44% of SKUs are unbranded.
    home = _menu_with_unbranded(
        dispensary_id='home',
        branded_skus={b: 6 for b in _DEFAULT_COHORT_MAJORITY_BRANDS},  # 30 branded
        unbranded_count=24,  # 24 / 54 = 44% unbranded
    )
    card = _merch_card(home, cohort)

    assert 'maintain' not in card['title'].lower(), (
        f"must not emit the smug maintain card when 44% of SKUs are "
        f"unbranded; got: {card['title']!r}"
    )
    # The card should name the unbranded-SKU fix.
    blob = ' '.join(
        str(card.get(k, '')) for k in ('title', 'observation', 'action')
    ).lower()
    assert 'brand' in blob and ('unbranded' in blob or 'tag' in blob or 'attribut' in blob), (
        f'card should direct the operator to tag unbranded SKUs; got: {card!r}'
    )


def test_merchandising_card_handles_empty_cohort_defensively():
    """Defensive guard: an empty cohort must not crash the card. The card
    falls through to the maintain branch since there are no missing brands
    to surface."""
    home = _menu_with_brands(
        dispensary_id='home',
        brand_skus={'Examplevape': 5, 'Example Banner': 4, 'Sample Prerolls': 6},
    )
    cohort: list[NormalizedMenu] = []
    # When there's no cohort, missing_brands is empty so the maintain
    # branch fires. We just need the call not to raise.
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    card = _merchandising_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )
    assert card is not None
    assert 'maintain' in card['title'].lower()


# ---------------------------------------------------------------------------
# PR 5.1a: breadth-card accessory suppression and reframe, plus pricing-card
# under-priced A/B test gating.
#
# Closes #160, #187, #200, #201, #216. The breadth card no longer recommends
# "Stock accessory" for narrow-and-deep premium stores, over-assorted
# stores, or cohorts where one outlier owns the cohort signal.
# When the rec DOES fire, the action copy leads with basket-builder
# economics, not search-rankings vanity. The pricing card no longer
# recommends a statistically meaningless A/B test on a single-SKU category;
# when the test IS viable the hold is extended from 2 to 4 weeks.
# ---------------------------------------------------------------------------


def _breadth_card_from(
    home, cohort, *,
    home_state: str | None = 'CA',
    positioning_chassis: dict | None = None,
) -> dict | None:
    """Call _breadth_card directly so the trim-to-top-7 step in
    generate_cards can't drop the card we're asserting on.

    Defaults home_state='CA' so the issue #308 adult-use gate still
    emits the 280E framing for legacy tests; pass a medical-only state
    (e.g. 'PA') to exercise the fallback copy. ``positioning_chassis``
    (issue #328) lets callers exercise the brand-house gate.
    """
    er = score_run(home, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, sc in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(sc)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    return _breadth_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
        home_state=home_state,
        positioning_chassis=positioning_chassis,
    )


def _menu_with_categories(
    *,
    dispensary_id: str,
    category_counts: dict[str, int],
    brands_per_category: int = 4,
    skus_per_brand: int = 1,
) -> NormalizedMenu:
    """Build a menu with explicit SKU counts per category.

    Each category gets `category_counts[c]` SKUs total, spread across
    distinct brands so brand_count tracks roughly category_count *
    brands_per_category when skus_per_brand=1.
    """
    products: list[NormalizedProduct] = []
    pi = 0
    for cat, total in category_counts.items():
        for n in range(total):
            products.append(
                NormalizedProduct(
                    id=f'{dispensary_id}-p{pi}',
                    name=f'Product {pi}',
                    brand=f'{dispensary_id}-{cat}-brand{n}',
                    category=cat,
                    size='3.5g',
                    price_cents=4500,
                    thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and '
                        'uplifting effects. Lab tested 22% THC.'
                    ),
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def test_breadth_card_suppresses_accessory_when_home_over_assorted():
    """#160, #201: over-assorted stores (home product_count >= cohort
    median * 1.5) should NOT be told to add accessories. They need
    rationalization, not more breadth.
    """
    # Cohort: 5 menus at ~200 SKUs each, all carrying accessory. Median
    # product_count = 200, so over-assorted cutoff is 300.
    cohort = [
        _menu_with_categories(
            dispensary_id=f'c{i}',
            category_counts={
                'flower': 80, 'vape': 40, 'edible': 30, 'preroll': 30,
                'concentrate': 10, 'accessory': 10,
            },
        )
        for i in range(5)
    ]
    # Home: 400 SKUs total (>= 200 * 1.5 = 300), missing accessory.
    home = _menu_with_categories(
        dispensary_id='home',
        category_counts={
            'flower': 200, 'vape': 100, 'edible': 50, 'preroll': 30,
            'concentrate': 20,
        },
    )
    card = _breadth_card_from(home, cohort)
    assert card is not None
    title = card['title'].lower()
    action = card['action'].lower()
    # Over-assorted suppression: the missing-category branch must not fire
    # for accessory.
    assert 'stock accessory' not in title, (
        f'over-assorted home should suppress accessory rec, got: '
        f'{card["title"]!r}'
    )
    assert 'accessory' not in title, (
        f'no accessory mention in title for over-assorted home, got: '
        f'{card["title"]!r}'
    )
    # Defensive: the action also must not lead with the accessory
    # basket-builder copy.
    assert '280e' not in action and 'grinders' not in action


def test_breadth_card_suppresses_accessory_when_home_narrow_and_deep():
    """#160, #200: narrow-and-deep premium stores (brand_count < 30 AND
    median_skus_per_brand >= 5) should NOT be told to add accessories.
    Accessories are 1-3% of revenue with thin margin - wrong category for
    a premium-positioned shop.
    """
    cohort = [
        _menu_with_categories(
            dispensary_id=f'c{i}',
            category_counts={
                'flower': 30, 'vape': 20, 'edible': 15, 'preroll': 10,
                'accessory': 8,
            },
        )
        for i in range(5)
    ]
    # Home: 20 brands, each with 6 SKUs in flower. brand_count = 20 < 30,
    # median_skus_per_brand = 6 >= 5 so Focused trips. Missing accessory.
    products: list[NormalizedProduct] = []
    pi = 0
    for b in range(20):
        for _ in range(6):
            products.append(
                NormalizedProduct(
                    id=f'home-p{pi}',
                    name=f'Product {pi}',
                    brand=f'PremiumBrand{b}',
                    category='flower',
                    size='3.5g',
                    price_cents=4500,
                    thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and '
                        'uplifting effects. Lab tested 22% THC.'
                    ),
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    home = NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )

    card = _breadth_card_from(home, cohort)
    assert card is not None
    title = card['title'].lower()
    assert 'stock accessory' not in title, (
        f'narrow-and-deep home should suppress accessory rec, got: '
        f'{card["title"]!r}'
    )
    assert 'accessory' not in title


def test_breadth_card_accessory_copy_uses_basket_builder_framing():
    """#200: when the accessory rec DOES fire, lead with basket-builder
    economics ($15-$30 attach, no 280E excise) rather than search-rankings
    vanity. Mid-pack home with no Focused / over-assorted shape.
    """
    # Cohort: 5 menus with diverse accessory coverage spread evenly across
    # menus so no single store dominates (gate 3 should NOT trip).
    cohort = [
        _menu_with_categories(
            dispensary_id=f'c{i}',
            category_counts={
                'flower': 25, 'vape': 18, 'edible': 12, 'preroll': 10,
                'accessory': 10,
            },
        )
        for i in range(5)
    ]
    # Home: mid-pack. 50 SKUs in flower + vape + edible (no accessory).
    # cohort median product_count ~= 75, so over-assorted cutoff = 112.5.
    # 50 < 112.5, gate 1 does not trip.
    home = _menu_with_categories(
        dispensary_id='home',
        category_counts={'flower': 25, 'vape': 15, 'edible': 10},
    )
    card = _breadth_card_from(home, cohort)
    assert card is not None
    title = card['title'].lower()
    action = card['action']
    action_lower = action.lower()
    # Missing-category branch fires; accessory in the missing list.
    assert 'accessory' in title, (
        f'expected accessory in missing-category title for mid-pack home, '
        f'got: {card["title"]!r}'
    )
    # Basket-builder framing must lead the action, not search-rankings.
    assert '280e' in action_lower, (
        f'expected 280E excise reference in basket-builder copy, got: '
        f'{action!r}'
    )
    assert 'attach' in action_lower or '$15' in action, (
        f'expected attach-rate / dollar lift framing, got: {action!r}'
    )
    assert 'pull search rankings' not in action_lower, (
        f'old search-rankings copy must be gone, got: {action!r}'
    )


def test_brand_pickup_card_excludes_brands_home_already_carries():
    """Issue #295: the cohort-majority brand list must be disjoint from
    the home's brand set even when capitalization or whitespace drifts.
    A card that says 'you don't carry Sample Brand' while Sample Brand is on
    the shelf makes the whole report look wrong.
    """
    # Every cohort store carries 'Sample Brand'. Home carries the same brand
    # as 'sample brand ' (raw POS export style). The card must not surface it
    # in the missing-brands list.
    cohort_pool = ('Sample Brand',) + tuple(f'CohortFiller{i}' for i in range(29))
    cohort = [
        _menu(dispensary_id=f'c{i}', n_products=120, brand_pool=cohort_pool)
        for i in range(5)
    ]
    home_pool = ('sample brand ',) + tuple(f'Indie{i}' for i in range(29))
    home = _menu(dispensary_id='home', n_products=150, brand_pool=home_pool)
    er = score_run(home, cohort)
    card = _merchandising_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=dict(er.normalized),
        cohort_dim_scores={},
        target_dim_lookup={d.dimension: d for d in er.dimensions},
        home_state='OR',
    )
    assert card is not None
    # Either the rec fired with Sample Brand filtered out, or it fell through
    # to the maintain branch - either way, the body must not name Sample Brand
    # as something the home should add.
    body = f'{card.get("observation", "")} {card.get("action", "")}'
    assert 'sample brand' not in body.lower(), (
        f'card body should not name Sample Brand (home already carries it); '
        f'got: {body!r}'
    )


def test_breadth_card_accessory_copy_drops_280e_for_medical_only_state():
    """Issue #308: the 280E excise framing is a rec-market signal. A
    medical-only operator (PA, MD, DE, etc.) faces different tax math
    and shouldn't see a rec keyed to recreational economics. The
    accessory copy should still recommend the basket-builder, just
    without the 280E hook.
    """
    cohort = [
        _menu_with_categories(
            dispensary_id=f'c{i}',
            category_counts={
                'flower': 25, 'vape': 18, 'edible': 12, 'preroll': 10,
                'accessory': 10,
            },
        )
        for i in range(5)
    ]
    home = _menu_with_categories(
        dispensary_id='home',
        category_counts={'flower': 25, 'vape': 15, 'edible': 10},
    )
    # PA is medical-only at the time of writing - falls outside
    # ADULT_USE_STATES.
    card = _breadth_card_from(home, cohort, home_state='PA')
    assert card is not None
    action = card['action']
    assert '280e' not in action.lower(), (
        f'PA (medical-only) breadth card must drop 280E framing, got: '
        f'{action!r}'
    )
    # Basket-builder lift still surfaces; only the 280E sub-clause goes.
    assert 'attaches +$15-$30 per basket' in action, (
        f'expected basket-builder framing without 280E, got: {action!r}'
    )



def test_breadth_card_suppresses_accessory_when_cohort_outlier_dominates():
    """#201: when a single cohort store accounts for >40% of cohort
    accessory SKUs, the cohort signal is a
    one-store artifact and should not drive a recommendation.
    """
    # Cohort: 4 menus with 5 accessory SKUs each + 1 menu with 100
    # accessory SKUs. Total = 120, outlier owns 100/120 = 83% > 40%.
    # All five menus still carry accessory so the missing-category list
    # picks it up (n=5 >= cohort * 0.5).
    cohort = [
        _menu_with_categories(
            dispensary_id=f'c{i}',
            category_counts={
                'flower': 30, 'vape': 20, 'edible': 15, 'accessory': 5,
            },
        )
        for i in range(4)
    ]
    cohort.append(
        _menu_with_categories(
            dispensary_id='c-outlier',
            category_counts={
                'flower': 30, 'vape': 20, 'edible': 15, 'accessory': 100,
            },
        )
    )
    # Home: mid-pack, no accessory. Avoid over-assorted / Focused shapes.
    home = _menu_with_categories(
        dispensary_id='home',
        category_counts={'flower': 25, 'vape': 15, 'edible': 10},
    )
    card = _breadth_card_from(home, cohort)
    assert card is not None
    title = card['title'].lower()
    assert 'accessory' not in title, (
        f'outlier-dominated cohort should suppress accessory rec, got: '
        f'{card["title"]!r}'
    )


def test_pricing_card_under_priced_suppresses_ab_test_when_sku_count_low():
    """#187, #216: A/B price test requires control + treatment split
    (n>=3 minimum to be statistically meaningful). With only 1 capsule SKU,
    swap the A/B test recommendation for a sell-through audit.
    """
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'capsule': 5000, 'flower': 4000, 'vape': 6000,
            },
        )
        for i in range(5)
    ]
    # Home: ONE capsule SKU priced 50% below cohort. Other categories at
    # parity so capsule is the only under-priced trigger.
    home_products: list[NormalizedProduct] = []
    # 1 capsule SKU.
    home_products.append(
        NormalizedProduct(
            id='home-cap1',
            name='Capsule 10mg',
            brand='HouseLabs',
            category='capsule',
            size='10mg',
            price_cents=2500,  # 50% below cohort $50
            thc_pct=None,
            description='Capsule for sleep.',
            image_url='https://x/p.png',
            in_stock=True,
        )
    )
    # Filler in other categories at parity.
    for i in range(30):
        home_products.append(
            NormalizedProduct(
                id=f'home-fl{i}',
                name=f'Flower {i}',
                brand='Examplevape',
                category='flower',
                size='3.5g',
                price_cents=4000,
                thc_pct=22.0,
                description=(
                    'Sativa-leaning hybrid with citrus notes and uplifting '
                    'effects. Lab tested 22% THC.'
                ),
                image_url='https://x/p.png',
                in_stock=True,
            )
        )
    for i in range(30):
        home_products.append(
            NormalizedProduct(
                id=f'home-vp{i}',
                name=f'Vape {i}',
                brand='Examplevape',
                category='vape',
                size='1g',
                price_cents=6000,
                thc_pct=85.0,
                description='Vape cart.',
                image_url='https://x/p.png',
                in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )

    card = _pricing_card_from(home, cohort)
    title = card['title'].lower()
    action = card['action'].lower()
    # The under-priced branch fires on capsule.
    assert 'capsule' in title, (
        f'expected capsule in under-priced title, got: {card["title"]!r}'
    )
    # A/B test recommendation must be suppressed for n=1 - the active
    # directive copy ("A/B a 5-8% price lift") must not appear.
    assert 'a/b a 5-8% price lift' not in action, (
        f'A/B test directive should be suppressed for 1-SKU category, got: '
        f'{card["action"]!r}'
    )
    # Replacement copy must reference the 30-day sell-through audit.
    assert 'sell-through' in action, (
        f'expected sell-through audit replacement copy, got: '
        f'{card["action"]!r}'
    )
    assert '30-day' in action or '30 day' in action
    # Replacement should explicitly state the test isn't meaningful.
    assert 'not statistically meaningful' in action or 'statistical' in action


def test_pricing_card_under_priced_keeps_ab_test_with_four_week_hold():
    """#216: when home category has >= 3 SKUs, the A/B test rec stands but
    the hold extends from 2 weeks to 4 weeks.
    """
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'flower': 5000, 'vape': 6000, 'edible': 3000,
            },
        )
        for i in range(5)
    ]
    # Home: 30 flower SKUs priced 30% below cohort.
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={
            'flower': 3500, 'vape': 6000, 'edible': 3000,
        },
    )
    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()
    # A/B test rec must still fire.
    assert 'a/b' in action, (
        f'expected A/B test rec for healthy SKU count, got: '
        f'{card["action"]!r}'
    )
    # Hold period must be 4 weeks, not 2.
    assert 'four weeks' in action, (
        f'expected four-week hold, got: {card["action"]!r}'
    )
    assert 'two weeks' not in action, (
        f'old two-week hold must be gone, got: {card["action"]!r}'
    )


# ---------------------------------------------------------------------------
# PR 5.1b (#161, #163, #193): over-priced multi-category branch must
# acknowledge the 3-component pricing system, flag small-sample
# categories as low-confidence, and stop recommending star SKUs get
# repriced down.
# ---------------------------------------------------------------------------


def test_over_priced_multi_category_action_names_three_sku_role_buckets():
    """#161, #163: when 3+ categories are over-market, the action must
    segment the recommendation by SKU role - commodity-floor (defend),
    competitive mid-tier (median chase), and value/craft (leave alone) -
    instead of prescribing a blanket ±10% target across the board.
    """
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'flower': 4000, 'vape': 6000, 'edible': 3000,
                'concentrate': 5000, 'preroll': 2000,
            },
        )
        for i in range(5)
    ]
    # Home: above market on 5 categories so the multi-category branch fires.
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={
            'flower': 5800, 'vape': 8400, 'edible': 4200,
            'concentrate': 7000, 'preroll': 2900,
        },
    )

    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()

    # All three pricing-system buckets must be named.
    assert 'commodity-floor' in action or 'commodity floor' in action, (
        f'expected commodity-floor bucket in action, got: '
        f'{card["action"]!r}'
    )
    assert 'competitive' in action, (
        f'expected competitive mid-tier bucket in action, got: '
        f'{card["action"]!r}'
    )
    assert (
        'value / craft' in action
        or 'value/craft' in action
        or 'craft' in action
    ), (
        f'expected value / craft bucket in action, got: {card["action"]!r}'
    )

    # Stars-don't-get-repriced-down rule must be present in some form.
    assert (
        'stars do not get repriced down' in action
        or 'stars never get repriced down' in action
        or 'leave these alone' in action
    ), (
        f'expected stars-do-not-get-repriced-down framing, got: '
        f'{card["action"]!r}'
    )


def test_over_priced_multi_category_action_does_not_prescribe_blanket_ten_percent():
    """#161, #163: the action must not collapse the 3-component pricing
    system into 'target ±10% of median on your top-20 SKUs by velocity'.
    Median chase belongs on competitive mid-tier SKUs only.
    """
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'flower': 4000, 'vape': 6000, 'edible': 3000,
                'concentrate': 5000, 'preroll': 2000,
            },
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={
            'flower': 5800, 'vape': 8400, 'edible': 4200,
            'concentrate': 7000, 'preroll': 2900,
        },
    )

    card = _pricing_card_from(home, cohort)
    action = card['action'].lower()

    # The old blanket prescription must not appear verbatim.
    assert (
        'for each category, target ±10% of median on your top-20'
        not in action
    ), (
        f'blanket ±10% prescription still present, got: {card["action"]!r}'
    )


def test_over_priced_multi_category_observation_flags_small_sample_categories():
    """#163: a category with fewer than 5 home SKUs is statistically
    unreliable for cohort-median comparison. The observation must annotate
    those categories with a small-sample / low-confidence flag.
    """
    # Cohort menus all priced normally across 5 categories.
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'flower': 4000, 'vape': 6000, 'edible': 3000,
                'concentrate': 5000, 'preroll': 2000,
            },
        )
        for i in range(5)
    ]
    # Home: 30 SKUs in flower / vape / edible (over-priced, healthy sample)
    # plus 2 beverage SKUs at 5x cohort beverage price (over-priced,
    # small sample). Add a third over-priced category and a fourth so the
    # multi-category branch fires.
    home_products: list[NormalizedProduct] = []
    pi = 0
    for cat, price in (
        ('flower', 5800),
        ('vape', 8400),
        ('edible', 4200),
        ('concentrate', 7000),
    ):
        for _ in range(30):
            home_products.append(
                NormalizedProduct(
                    id=f'home-p{pi}',
                    name=f'Product {pi}',
                    brand='Examplevape',
                    category=cat,
                    size='3.5g',
                    price_cents=price,
                    thc_pct=22.0,
                    description=(
                        'Sativa-leaning hybrid with citrus notes and '
                        'uplifting effects. Lab tested 22% THC.'
                    ),
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
            pi += 1
    # Cohort has no 'beverage', so add it on both sides so the comparison
    # actually fires. Cohort beverage: 30 SKUs at $11. Home beverage:
    # 2 SKUs at $40 (way over). 2 < 5 = small sample.
    for menu in cohort:
        beverage_products = []
        for j in range(30):
            beverage_products.append(
                NormalizedProduct(
                    id=f'{menu.dispensary_id}-bev{j}',
                    name=f'Beverage {j}',
                    brand='Cann',
                    category='beverage',
                    size='12oz',
                    price_cents=1100,
                    thc_pct=None,
                    description='Low-dose beverage.',
                    image_url='https://x/p.png',
                    in_stock=True,
                )
            )
        # NormalizedMenu products is a tuple; rebuild it.
        menu_idx = cohort.index(menu)
        cohort[menu_idx] = NormalizedMenu(
            dispensary_id=menu.dispensary_id,
            source=menu.source,
            read_at=menu.read_at,
            products=menu.products + tuple(beverage_products),
        )
    # Home beverage: 2 SKUs at $40 (267% over cohort $11).
    for j in range(2):
        home_products.append(
            NormalizedProduct(
                id=f'home-bev{j}',
                name=f'CBD Seltzer {j}',
                brand='HouseLabs',
                category='beverage',
                size='12oz',
                price_cents=4000,
                thc_pct=None,
                description='Premium CBD seltzer.',
                image_url='https://x/p.png',
                in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )

    card = _pricing_card_from(home, cohort)
    observation = card['observation'].lower()

    # Beverage shows up in the over-market summary AND carries the
    # small-sample / low-confidence flag.
    assert 'beverage' in observation, (
        f'expected beverage in observation, got: {card["observation"]!r}'
    )
    assert (
        'small sample' in observation
        and ('low confidence' in observation or 'low-confidence' in observation)
    ), (
        f'expected small-sample / low-confidence annotation, got: '
        f'{card["observation"]!r}'
    )


def test_over_priced_multi_category_observation_does_not_flag_healthy_samples():
    """The small-sample annotation must only fire on categories under 5
    home SKUs. Categories with 30 SKUs must not be annotated."""
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={
                'flower': 4000, 'vape': 6000, 'edible': 3000,
                'concentrate': 5000, 'preroll': 2000,
            },
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={
            'flower': 5800, 'vape': 8400, 'edible': 4200,
            'concentrate': 7000, 'preroll': 2900,
        },
    )

    card = _pricing_card_from(home, cohort)
    observation = card['observation'].lower()
    # Healthy 30-SKU categories should NOT carry the small-sample tag.
    assert 'small sample' not in observation, (
        f'30-SKU categories should not be annotated small-sample, got: '
        f'{card["observation"]!r}'
    )


# ---------------------------------------------------------------------------
# PR 5.1c (#194): non-3.5g missing-mid-band card promoted into action plan.
# ---------------------------------------------------------------------------


def test_mid_band_card_fires_for_missing_mid_on_non_3_5g_baskets():
    """PR 5.1c (#194): when the home has missing-mid on non-3.5g baskets
    (Flower 1g, Vape 0.5g, Edible 10mg, etc.), surface a merchandising
    card that names the affected baskets with cohort mid centroids."""
    # Build a cohort that carries Flower 1g and Vape 0.5g across all 3 bands.
    cohort_flower_1g = (
        list(range(1000, 1601, 50))
        + list(range(1800, 2401, 50))
        + list(range(2600, 3201, 50))
    )
    cohort_vape_05g = (
        list(range(3000, 3601, 50))
        + list(range(4500, 5101, 50))
        + list(range(6000, 6601, 50))
    )
    cohort_menus: list[NormalizedMenu] = []
    for i in range(3):
        products: list[NormalizedProduct] = []
        for j, price in enumerate(cohort_flower_1g):
            products.append(
                NormalizedProduct(
                    id=f'c{i}-f1g-{j}', name=f'Flower 1g {j}', brand='Examplevape',
                    category='flower', size='1g', price_cents=price,
                    thc_pct=22.0, description='hybrid sativa citrus notes lab tested',
                    image_url='https://x/p.png', in_stock=True,
                )
            )
        for j, price in enumerate(cohort_vape_05g):
            products.append(
                NormalizedProduct(
                    id=f'c{i}-v05g-{j}', name=f'Vape 0.5g {j}', brand='Examplevape',
                    category='vape', size='0.5g', price_cents=price,
                    thc_pct=85.0, description='hybrid sativa citrus notes lab tested',
                    image_url='https://x/p.png', in_stock=True,
                )
            )
        cohort_menus.append(NormalizedMenu(
            dispensary_id=f'c{i}', source='csv',
            read_at=datetime.now(timezone.utc), products=tuple(products),
        ))
    # Home: value + top on Flower 1g, value + top on Vape 0.5g, no mid on either.
    home_products: list[NormalizedProduct] = []
    for j, price in enumerate([1200, 1300, 1400, 2900, 3000, 3100]):
        home_products.append(
            NormalizedProduct(
                id=f'home-f1g-{j}', name=f'Flower 1g {j}', brand='Examplevape',
                category='flower', size='1g', price_cents=price,
                thc_pct=22.0, description='hybrid sativa citrus notes lab tested',
                image_url='https://x/p.png', in_stock=True,
            )
        )
    for j, price in enumerate([3200, 3300, 3400, 6300, 6400, 6500]):
        home_products.append(
            NormalizedProduct(
                id=f'home-v05g-{j}', name=f'Vape 0.5g {j}', brand='Examplevape',
                category='vape', size='0.5g', price_cents=price,
                thc_pct=85.0, description='hybrid sativa citrus notes lab tested',
                image_url='https://x/p.png', in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(home_products),
    )
    er = score_run(home, cohort_menus)
    cards = generate_cards(er, home, cohort_menus)
    mid_band_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier price band' in c['title'].lower()
    ]
    assert len(mid_band_cards) == 1, (
        f'expected 1 mid-band coverage card, got '
        f'{[c["title"] for c in cards]}'
    )
    card = mid_band_cards[0]
    obs = card['observation'].lower()
    # Should mention each affected basket + its mid centroid.
    assert 'flower 1g' in obs
    assert 'vape 0.5g' in obs
    # Should cite the 55-65% conversion stat.
    assert '55' in obs and '65' in obs
    # Mid-band coverage is structurally important, so impact >= medium.
    assert card['estimated_impact'] >= 1.5


def test_mid_band_card_does_not_fire_without_missing_mid_baskets():
    """If no non-3.5g basket has missing_mid verdict, no card emits."""
    cohort_prices = (
        list(range(2000, 3001, 100))
        + list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
    )
    cohort = [
        _flower_priced(
            dispensary_id=f'c{i}',
            prices_by_size={'3.5g': cohort_prices},
        )
        for i in range(3)
    ]
    # Home matches cohort across all bands on 3.5g; no other baskets in play.
    home = _flower_priced(
        dispensary_id='home',
        prices_by_size={'3.5g': [2400, 3700, 6000]},
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    mid_band_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier price band' in c['title'].lower()
    ]
    assert mid_band_cards == []


def test_mid_band_card_excludes_3_5g_flower_to_avoid_duplication():
    """The Flower 3.5g card is already promoted by ``_flower_mid_band_card``
    with impact 5.0; the new mid-band card must not duplicate it."""
    cohort_flower_3_5g = (
        list(range(2000, 3001, 100))
        + list(range(3500, 4501, 100))
        + list(range(5500, 6501, 100))
    )
    cohort_flower_1g = (
        list(range(1000, 1601, 50))
        + list(range(1800, 2401, 50))
        + list(range(2600, 3201, 50))
    )
    cohort = [
        _flower_priced(
            dispensary_id=f'c{i}',
            prices_by_size={
                '3.5g': cohort_flower_3_5g,
                '1g': cohort_flower_1g,
            },
        )
        for i in range(3)
    ]
    # Missing mid on BOTH 3.5g AND 1g - the 3.5g card should fire,
    # and the new mid-band card should cover 1g (NOT 3.5g).
    home = _flower_priced(
        dispensary_id='home',
        prices_by_size={
            '3.5g': [2400, 2600, 6000, 6200],
            '1g': [1200, 1300, 2900, 3000],
        },
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    mid_band_cards = [
        c for c in cards
        if c['dimension'] == 'merchandising'
        and 'mid-tier price band' in c['title'].lower()
    ]
    if mid_band_cards:
        card = mid_band_cards[0]
        # Card must mention 1g but NOT mention 3.5g in observation
        # (3.5g is owned by the separate _flower_mid_band_card).
        assert 'flower 1g' in card['observation'].lower()
        assert '3.5g' not in card['observation'].lower()


# ---------------------------------------------------------------------------
# PR 5.1c (#195): inline first-5 SKU examples on data-quality cards.
# ---------------------------------------------------------------------------


def _menu_with_named_products(
    *,
    dispensary_id: str,
    products: list[NormalizedProduct],
) -> NormalizedMenu:
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def test_metadata_card_lists_first_five_affected_skus(cohort):
    """The metadata card surfaces specific SKUs the operator needs to fix."""
    # Build a home menu with 7 products missing size - the card should
    # name the first 5 of them by stable order in the observation.
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'Blue Dream {i}', brand='Examplevape',
            category='flower', size=None,
            price_cents=3500, thc_pct=22.0, description='hybrid lab tested',
            image_url='https://x/p.png', in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    metadata_cards = [
        c for c in cards if c['dimension'] == 'metadata_completeness'
    ]
    assert metadata_cards
    obs = metadata_cards[0]['observation']
    assert 'Examples:' in obs
    # First 5 affected products should be named.
    for i in range(5):
        assert f'Blue Dream {i}' in obs
    # The 6th and 7th should NOT be inlined (only first 5).
    assert 'Blue Dream 6' not in obs


def test_content_card_lists_first_five_affected_skus(cohort):
    """Content card surfaces SKUs with missing or short descriptions."""
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'Sour Diesel {i}', brand='Example Banner',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0, description=None,
            image_url='https://x/p.png', in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    content_cards = [c for c in cards if c['dimension'] == 'content_quality']
    assert content_cards
    obs = content_cards[0]['observation']
    assert 'Examples:' in obs
    for i in range(5):
        assert f'Sour Diesel {i}' in obs


def test_polish_card_lists_first_five_affected_skus(cohort):
    """Polish card surfaces SKUs with missing/placeholder images."""
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'OG Kush {i}', brand='Sample Prerolls',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0,
            description='hybrid sativa citrus notes lab tested',
            image_url=None, in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    polish_cards = [c for c in cards if c['dimension'] == 'polish_hygiene']
    assert polish_cards
    obs = polish_cards[0]['observation']
    assert 'Examples:' in obs
    for i in range(5):
        assert f'OG Kush {i}' in obs


def test_polish_card_title_only_says_placeholder_when_no_missing(cohort):
    """PR 5.8: title and observation reflect what is actually present.

    Previously the title was always 'Replace N placeholder/missing
    product images', which contradicts the observation ('0 products
    have no image and 87 use placeholder art') when no_image == 0.
    This happened on the Polish &
    Hygiene panel.
    """
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'Wedding Cake {i}', brand='Sample Edibles',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0,
            description='hybrid lab tested sativa citrus notes',
            image_url='https://cdn/placeholder.png',
            in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    polish_cards = [c for c in cards if c['dimension'] == 'polish_hygiene']
    assert polish_cards
    title = polish_cards[0]['title']
    obs = polish_cards[0]['observation']
    # Title must not include '/missing' when 0 are fully missing.
    assert '/missing' not in title, f'unexpected /missing in title: {title!r}'
    assert 'placeholder' in title.lower()
    # Observation must not double-count.
    assert '0 products have no image' not in obs


def test_polish_card_title_only_says_missing_when_no_placeholders(cohort):
    """Mirror of the prior test: when every affected SKU has a null
    image_url and none uses placeholder art, the title and copy must
    only reference 'missing' images.
    """
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'OG Kush {i}', brand='Sample Prerolls',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0,
            description='hybrid lab tested sativa citrus notes',
            image_url=None,
            in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    polish_cards = [c for c in cards if c['dimension'] == 'polish_hygiene']
    assert polish_cards
    title = polish_cards[0]['title']
    obs = polish_cards[0]['observation']
    assert 'placeholder' not in title.lower(), (
        f'unexpected placeholder in title: {title!r}'
    )
    assert 'missing' in title.lower()
    assert 'placeholder art' not in obs


def test_compliance_card_lists_first_five_affected_skus(cohort):
    """Compliance card surfaces flower/vape/concentrate SKUs missing THC%."""
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'Wedding Cake {i}', brand='Sample Edibles',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=None,
            description='hybrid lab tested sativa citrus notes',
            image_url='https://x/p.png', in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    compliance_cards = [
        c for c in cards if c['dimension'] == 'compliance_signals'
    ]
    assert compliance_cards
    obs = compliance_cards[0]['observation']
    assert 'Examples:' in obs
    for i in range(5):
        assert f'Wedding Cake {i}' in obs


def test_sku_examples_omitted_when_zero_affected(cohort):
    """When the card hits the maintain branch (0 affected SKUs), no
    'Examples:' line should appear in the observation."""
    # Fully attributed home menu - should hit maintain branches everywhere.
    home = _menu(dispensary_id='home', n_products=100)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    for card in cards:
        if card['dimension'] in (
            'metadata_completeness',
            'content_quality',
            'polish_hygiene',
            'compliance_signals',
        ):
            assert 'Examples:' not in card['observation']


# ---------------------------------------------------------------------------
# PR 5.1d (#219, #234): positioning chassis classifier + bench-absorption.
# ---------------------------------------------------------------------------


def _menu_custom(
    *,
    dispensary_id: str,
    n_products: int,
    brands: tuple[str, ...],
    price_cents: int,
    categories: tuple[str, ...] = ('flower', 'vape', 'edible'),
    has_description: bool = True,
    has_thc: bool = True,
) -> NormalizedMenu:
    """Build a menu with explicit brand mix, price, and category share."""
    products: list[NormalizedProduct] = []
    for i in range(n_products):
        cat = categories[i % len(categories)]
        products.append(
            NormalizedProduct(
                id=f'{dispensary_id}-p{i}',
                name=f'Product {i}',
                brand=brands[i % len(brands)],
                category=cat,
                size='3.5g',
                price_cents=price_cents,
                thc_pct=22.0 if has_thc else None,
                description=(
                    'Sativa-leaning hybrid with citrus notes and uplifting '
                    'effects. Lab tested 22% THC. Genetics: Blue Dream cross.'
                ) if has_description else None,
                image_url='https://x/p.png',
                in_stock=True,
            )
        )
    return NormalizedMenu(
        dispensary_id=dispensary_id,
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )


def test_positioning_chassis_premium():
    """Premium: narrow-and-deep (<30 brands, >=5 SKUs/brand), prices well
    above cohort, healthy content. Defending the price is the strategy."""
    from api.services.scoring.positioning import (
        CHASSIS_PREMIUM,
        classify_positioning_chassis,
    )

    # 25 brands * 5 SKUs each = 125 SKUs. Median SKUs per brand = 5.
    home_brands = tuple(f'Brand{i}' for i in range(25))
    home = _menu_custom(
        dispensary_id='home',
        n_products=125,
        brands=home_brands,
        price_cents=5500,  # ~30% above cohort
    )
    cohort_brands = tuple(f'CBrand{i}' for i in range(50))  # diluted depth
    cohort = [
        _menu_custom(
            dispensary_id=f'c{i}',
            n_products=120,
            brands=cohort_brands,
            price_cents=4200,
        )
        for i in range(3)
    ]
    # High content score for the premium gate.
    home_dim_normalized = {'content_quality': 85.0}
    chassis = classify_positioning_chassis(
        home, cohort, 70.0, home_dim_normalized=home_dim_normalized,
    )
    assert chassis['chassis'] == CHASSIS_PREMIUM
    assert chassis['label'].startswith('Premium')
    assert 'narrow-and-deep' in chassis['rationale']
    assert chassis['defensive_moats']


def test_positioning_chassis_value_volume():
    """Value/Volume: wide assortment (>=cohort_median * 1.2), prices well
    below cohort. The price IS the marketing."""
    from api.services.scoring.positioning import (
        CHASSIS_VALUE_VOLUME,
        classify_positioning_chassis,
    )

    # Wide assortment with broad brand mix, low prices.
    home_brands = tuple(f'Brand{i}' for i in range(60))
    home = _menu_custom(
        dispensary_id='home',
        n_products=300,
        brands=home_brands,
        price_cents=2800,  # ~32% below cohort
    )
    cohort_brands = tuple(f'CBrand{i}' for i in range(40))
    cohort = [
        _menu_custom(
            dispensary_id=f'c{i}',
            n_products=200,
            brands=cohort_brands,
            price_cents=4100,
        )
        for i in range(3)
    ]
    chassis = classify_positioning_chassis(home, cohort, 60.0)
    assert chassis['chassis'] == CHASSIS_VALUE_VOLUME
    assert 'Value/Volume' in chassis['label']
    assert '32%' in chassis['rationale'] or 'below cohort' in chassis['rationale']
    assert chassis['defensive_moats']


def test_positioning_chassis_medical():
    """Medical: high THC disclosure rate (>=85%) AND heavy CBD/tincture/
    topical mix (>=15%)."""
    from api.services.scoring.positioning import (
        CHASSIS_MEDICAL,
        classify_positioning_chassis,
    )

    # Build a menu where 30% of SKUs are CBD/tincture/topical and 100%
    # of THC-relevant SKUs disclose THC.
    home = _menu_custom(
        dispensary_id='home',
        n_products=100,
        brands=('Care', 'Wellness', 'Patient'),
        price_cents=4500,
        categories=('flower', 'flower', 'vape', 'tincture', 'cbd', 'topical', 'flower'),
        has_thc=True,
    )
    cohort = [
        _menu_custom(
            dispensary_id=f'c{i}',
            n_products=120,
            brands=('Examplevape', 'Example Banner', 'Sample Prerolls'),
            price_cents=4200,
        )
        for i in range(3)
    ]
    chassis = classify_positioning_chassis(home, cohort, 65.0)
    assert chassis['chassis'] == CHASSIS_MEDICAL
    assert 'Medical' in chassis['label']
    assert chassis['defensive_moats']


def test_positioning_chassis_undifferentiated_default():
    """Issue #299: when no archetype trips AND no concentration risk fires,
    the chassis must be Undifferentiated ('strategic fork unresolved'), not
    Lifestyle ('balanced shelf'). The honest read is that the operator has
    not committed to a chassis."""
    from api.services.scoring.positioning import (
        CHASSIS_UNDIFFERENTIATED,
        classify_positioning_chassis,
    )

    home_brands = tuple(f'Brand{i}' for i in range(40))
    home = _menu_custom(
        dispensary_id='home',
        n_products=110,
        brands=home_brands,
        price_cents=4200,  # at cohort
    )
    cohort_brands = tuple(f'CBrand{i}' for i in range(35))
    cohort = [
        _menu_custom(
            dispensary_id=f'c{i}',
            n_products=115,
            brands=cohort_brands,
            price_cents=4200,
        )
        for i in range(3)
    ]
    chassis = classify_positioning_chassis(home, cohort, 60.0)
    assert chassis['chassis'] == CHASSIS_UNDIFFERENTIATED
    assert 'drifting' in chassis['label'].lower()
    assert 'Strategic fork unresolved' in chassis['rationale']


def test_positioning_chassis_tiny_sample_falls_through():
    """Below the 25-SKU floor we can't classify - return Lifestyle with a
    rationale that names the constraint."""
    from api.services.scoring.positioning import (
        CHASSIS_LIFESTYLE,
        classify_positioning_chassis,
    )

    home = _menu_custom(
        dispensary_id='home',
        n_products=10,
        brands=('Brand1',),
        price_cents=4000,
    )
    cohort = [
        _menu_custom(
            dispensary_id=f'c{i}',
            n_products=100,
            brands=('Examplevape', 'Example Banner'),
            price_cents=4200,
        )
        for i in range(3)
    ]
    chassis = classify_positioning_chassis(home, cohort, 50.0)
    assert chassis['chassis'] == CHASSIS_LIFESTYLE
    assert 'too small' in chassis['rationale']


def test_pricing_card_adds_premium_caveat_when_chassis_is_premium(cohort):
    """When the home is over-priced AND chassis is Premium, the pricing
    card action copy includes a chassis-aware caveat that defends the
    price as part of the brand promise."""
    # Home over-priced across all categories.
    products: list[NormalizedProduct] = []
    for i in range(60):
        cat = ('flower', 'vape', 'edible', 'concentrate', 'preroll')[i % 5]
        products.append(
            NormalizedProduct(
                id=f'home-p{i}', name=f'Product {i}', brand='Premium',
                category=cat, size='3.5g',
                price_cents=6500,  # well above cohort 3500-4400
                thc_pct=22.0,
                description='hybrid lab tested sativa citrus notes genetics',
                image_url='https://x/p.png', in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(products),
    )
    er = score_run(home, cohort)
    premium_chassis = {
        'chassis': 'premium',
        'label': 'Premium operator',
        'rationale': 'narrow-and-deep, prices above cohort',
        'defensive_moats': ['Brand depth'],
        'secondary': None,
    }
    cards = generate_cards(
        er, home, cohort, positioning_chassis=premium_chassis,
    )
    pricing = [c for c in cards if c['dimension'] == 'pricing_competitiveness']
    assert pricing
    action = pricing[0]['action']
    assert 'Premium positioning is intentional' in action


def test_pricing_card_skips_premium_caveat_when_no_chassis(cohort):
    """When positioning_chassis is None, the pricing card copy stays
    chassis-agnostic - the Premium caveat does not appear."""
    products: list[NormalizedProduct] = []
    for i in range(60):
        cat = ('flower', 'vape', 'edible', 'concentrate', 'preroll')[i % 5]
        products.append(
            NormalizedProduct(
                id=f'home-p{i}', name=f'Product {i}', brand='Premium',
                category=cat, size='3.5g', price_cents=6500,
                thc_pct=22.0,
                description='hybrid lab tested sativa citrus notes genetics',
                image_url='https://x/p.png', in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(products),
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    pricing = [c for c in cards if c['dimension'] == 'pricing_competitiveness']
    assert pricing
    assert 'Premium positioning is intentional' not in pricing[0]['action']


# ---------------------------------------------------------------------------
# Bench-absorption (#234)
# ---------------------------------------------------------------------------


def test_bench_absorption_returns_none_when_total_below_60_hours():
    """Below 60 hours one quarter of focused work covers it - no callout.

    Issue #314: hour table now reflects focused-work labor only (no
    calendar wait time rolled in), so the numbers per card are smaller
    than the legacy table.
    """
    from api.services.scoring.improvements import (
        _bench_absorption_note,
        _estimate_total_effort_hours,
    )

    # Three pricing cards = 3 * 5h = 15h, well under the 60h floor.
    cards = [
        {'dimension': 'pricing_competitiveness', 'tier': 'action'},
        {'dimension': 'pricing_competitiveness', 'tier': 'action'},
        {'dimension': 'pricing_competitiveness', 'tier': 'action'},
    ]
    assert _estimate_total_effort_hours(cards) == 15
    assert _bench_absorption_note(cards) is None


def test_bench_absorption_medium_threshold_emits_quarter_note():
    """60-200 hours: pace-yourself / sequence-by-quarter note.

    Issue #314: focused-work hours per card dropped, so this test now
    needs more cards to clear the 60h floor.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    # Build a mix that lands between 60 and 200 focused-work hours.
    # 4 catalog_breadth (4 * 35 = 140) + 1 content_quality (20) = 160h.
    cards = [
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'content_quality', 'tier': 'action'},
    ]
    note = _bench_absorption_note(cards)
    assert note is not None
    assert '160' in note
    assert 'pace yourself' in note or 'sequence by quarter' in note


def test_bench_absorption_high_threshold_emits_roadmap_note():
    """Above 200 hours: 12-month roadmap / hiring-against-pain note."""
    from api.services.scoring.improvements import _bench_absorption_note

    # Six catalog_breadth (6 * 35 = 210) crosses the 200h ceiling.
    cards = [
        {'dimension': 'catalog_breadth', 'tier': 'action'}
        for _ in range(6)
    ]
    note = _bench_absorption_note(cards)
    assert note is not None
    assert '12-month roadmap' in note
    assert 'Pricing Manager' in note or 'Compliance' in note


def test_bench_absorption_ignores_hygiene_tier_cards():
    """PR 5.11 (#282): hygiene-only plans must NOT trigger the bench note.

    A report with only hygiene cards says 'No improvements flagged - menu is
    healthy'. A large workload estimate on the same page would contradict
    that. Hygiene cards are explicitly framed elsewhere as background
    maintenance, so they cannot drive a hire-against-pain warning.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    # Seven hygiene cards = same dimension mix that would normally exceed
    # 200h. Without the tier filter this would emit the roadmap warning.
    cards = [
        {'dimension': 'metadata_completeness', 'tier': 'hygiene'},
        {'dimension': 'content_quality', 'tier': 'hygiene'},
        {'dimension': 'merchandising', 'tier': 'hygiene'},
        {'dimension': 'catalog_breadth', 'tier': 'hygiene'},
        {'dimension': 'polish_hygiene', 'tier': 'hygiene'},
        {'dimension': 'pricing_competitiveness', 'tier': 'hygiene'},
        {'dimension': 'compliance_signals', 'tier': 'hygiene'},
    ]
    assert _bench_absorption_note(cards) is None


def test_bench_absorption_mixed_tiers_only_counts_action():
    """When the plan mixes tiers, only action-tier hours contribute."""
    from api.services.scoring.improvements import _bench_absorption_note

    cards = [
        # Three action-tier catalog_breadth cards: 3 * 35 = 105 focused
        # hours, comfortably over the 60h floor but under 200h.
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        # Plus a pile of hygiene work that should NOT push us into the
        # roadmap branch.
        {'dimension': 'catalog_breadth', 'tier': 'hygiene'},
        {'dimension': 'merchandising', 'tier': 'hygiene'},
        {'dimension': 'merchandising', 'tier': 'hygiene'},
    ]
    note = _bench_absorption_note(cards)
    assert note is not None
    # 105h action -> medium-threshold note, not roadmap.
    assert '105' in note
    assert '12-month roadmap' not in note


def test_bench_absorption_uses_explicit_effort_label_when_present():
    """Cards carrying ``effort_label`` use that instead of the
    per-dimension fallback - keeps the math consistent if a generator
    overrides the default for one card.

    Issue #314: explicit label '4-8 weeks' now resolves to 25 focused-
    work hours (was 60 under the legacy table). Pricing fallback is 5h.
    """
    from api.services.scoring.improvements import _estimate_total_effort_hours

    cards = [
        {'dimension': 'pricing_competitiveness', 'effort_label': '4-8 weeks'},
        {'dimension': 'pricing_competitiveness'},
    ]
    # 25 (explicit '4-8 weeks') + 5 (pricing fallback) = 30 hours.
    assert _estimate_total_effort_hours(cards) == 30


# ---------------------------------------------------------------------------
# Issue #339: SKU-tier branching on the bench-absorption note.
# ---------------------------------------------------------------------------


def _bench_absorption_cards(n_action: int = 3) -> list[dict]:
    """Build N action-tier catalog_breadth cards. Each contributes 35h
    of focused work, so 3 cards lands at 105h - over the 60h floor and
    under the 200h roadmap ceiling.
    """
    return [
        {'dimension': 'catalog_breadth', 'tier': 'action'}
        for _ in range(n_action)
    ]


def test_bench_absorption_large_sku_count_emits_team_split_copy():
    """Issue #339: a store with 2,000 SKUs has
    buyer + content-lead seats. The note must NOT tell them to pace
    themselves like a single-store owner.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    cards = _bench_absorption_cards()
    note = _bench_absorption_note(cards, home_sku_count=2000)
    assert note is not None
    assert 'buyer' in note.lower(), (
        f'large-tier note must name the buyer seat split, got: {note!r}'
    )
    assert 'content lead' in note.lower()
    assert 'sequence by quarter' not in note.lower()
    assert '2000 SKUs' in note


def test_bench_absorption_small_sku_count_emits_monthly_sequencing():
    """Issue #339: a 200-SKU single store needs
    monthly sequencing copy, not the templated quarterly framing.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    cards = _bench_absorption_cards()
    note = _bench_absorption_note(cards, home_sku_count=200)
    assert note is not None
    assert 'sequence by month' in note.lower(), (
        f'small-tier note must surface monthly sequencing, got: {note!r}'
    )
    assert '200 SKUs' in note
    assert 'buyer and a content lead' not in note.lower()


def test_bench_absorption_just_under_300_skus_takes_small_branch():
    """Issue #339: 299 SKUs is under the 300
    threshold so it follows the small-tier path with monthly
    sequencing.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    cards = _bench_absorption_cards()
    note = _bench_absorption_note(cards, home_sku_count=299)
    assert note is not None
    assert 'sequence by month' in note.lower()


def test_bench_absorption_medium_sku_count_keeps_legacy_copy():
    """Issue #339: 300-1000 SKU range stays on the existing GM/owner
    workload framing - that copy is calibrated for that tier.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    cards = _bench_absorption_cards()
    note = _bench_absorption_note(cards, home_sku_count=500)
    assert note is not None
    assert 'GM/owner workload' in note
    assert 'sequence by month' not in note.lower()
    assert 'buyer and a content lead' not in note.lower()


def test_bench_absorption_unknown_sku_count_falls_back_to_legacy_copy():
    """Issue #339: legacy callers that don't pass home_sku_count keep
    the existing GM/owner framing - no surprise behavior on omission.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    cards = _bench_absorption_cards()
    note = _bench_absorption_note(cards)
    assert note is not None
    assert 'GM/owner workload' in note


def test_bench_absorption_roadmap_threshold_overrides_sku_tier():
    """Issue #339: when total hours >200, the 'hire against pain' /
    12-month roadmap framing wins regardless of SKU tier - that
    threshold is a revenue-tier signal, not an SKU-tier one.
    """
    from api.services.scoring.improvements import _bench_absorption_note

    # 8 catalog_breadth action cards = 8 * 35 = 280h, over the 200h ceiling.
    cards = _bench_absorption_cards(n_action=8)
    note = _bench_absorption_note(cards, home_sku_count=1500)
    assert note is not None
    assert '12-month roadmap' in note
    assert 'buyer and a content lead' not in note.lower()


def test_bench_absorption_skips_cards_with_unknown_effort():
    """Defensive: a card with an unrecognized effort label does not
    crash the total - it just contributes zero hours."""
    from api.services.scoring.improvements import _estimate_total_effort_hours

    cards = [
        {'dimension': 'pricing_competitiveness'},  # 5
        {'dimension': 'something_unknown'},        # 0 (skipped)
        {'effort_label': 'never heard of it'},     # 0 (skipped)
    ]
    assert _estimate_total_effort_hours(cards) == 5


# ---------------------------------------------------------------------------
# Issue #333: thin-cohort caveat on bench_absorption_note.
# ---------------------------------------------------------------------------


def test_bench_absorption_prepends_thin_cohort_caveat_when_n_below_5():
    """Issue #333: cohort_size < 5 must prepend a thin-cohort caveat so
    the operator reads every cohort-relative figure as directional."""
    from api.services.scoring.improvements import _bench_absorption_note

    cards = [
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
    ]
    note = _bench_absorption_note(cards, cohort_size=3)
    assert note is not None
    assert note.startswith('Thin cohort (3 comps)')
    assert 'directional, not prescriptive' in note
    # The body (hours math) is still present after the caveat.
    assert '105' in note


def test_bench_absorption_no_caveat_when_cohort_size_5_or_more():
    """At n=5 the cohort is no longer thin - skip the caveat."""
    from api.services.scoring.improvements import _bench_absorption_note

    cards = [
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
    ]
    note = _bench_absorption_note(cards, cohort_size=5)
    assert note is not None
    assert not note.startswith('Thin cohort')


def test_bench_absorption_no_caveat_when_cohort_size_omitted():
    """Backwards-compat: legacy callers that omit cohort_size keep the
    pre-#333 behaviour verbatim."""
    from api.services.scoring.improvements import _bench_absorption_note

    cards = [
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
        {'dimension': 'catalog_breadth', 'tier': 'action'},
    ]
    note = _bench_absorption_note(cards)
    assert note is not None
    assert not note.startswith('Thin cohort')



# ---------------------------------------------------------------------------
# PR 5.4 (#236, #247, #257): freshness gate, polish copy, and tier split.
# ---------------------------------------------------------------------------


def test_polish_card_omits_unsourced_click_through_claim():
    """#247: the prior copy claimed listings without images get 'roughly
    half the click-through' - an unsourced stat. Replaced with an
    sentence about cohort underperformance."""
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'OG Kush {i}', brand='Sample Prerolls',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0,
            description='hybrid sativa citrus notes lab tested',
            image_url=None, in_stock=True,
        )
        for i in range(7)
    ]
    home = _menu_with_named_products(dispensary_id='home', products=products)
    cohort_menus = [_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    er = score_run(home, cohort_menus)
    cards = generate_cards(er, home, cohort_menus)
    polish = next(c for c in cards if c['dimension'] == 'polish_hygiene')
    obs = polish['observation'].lower()
    assert 'half the click-through' not in obs, (
        f'unsourced click-through claim still present: {polish["observation"]!r}'
    )
    assert 'consistently underperform' in obs, (
        f'expected cohort-underperformance phrasing, got: {polish["observation"]!r}'
    )


def test_freshness_publish_cadence_suppressed_when_at_or_above_cohort_top():
    """#236: when home freshness sits at or near cohort top + healthy
    in-stock + live menu sync, the +0.5 publish-cadence recommendation
    is mechanical. Suppress in favor of a generic maintain card."""
    home = _fresh_menu(dispensary_id='home', n_products=80)
    # Make home freshness lower so the saturation gate from #165 doesn't
    # also kick in - we want to exercise the new cohort-top gate.
    home_obj = _fresh_menu(dispensary_id='home', n_products=80)
    cohort = [_fresh_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    er = score_run(home_obj, cohort)
    cohort_dim_scores: dict[str, list[float]] = {}
    for cs in er.competitor_scores or ():
        for dim, sc in cs.dimensions_normalized.items():
            cohort_dim_scores.setdefault(dim, []).append(sc)
    target_dim_lookup = {d.dimension: d for d in er.dimensions}
    # Drop home subscores below 90 so #165 doesn't short-circuit, while
    # leaving the home at the cohort top by setting an even higher
    # cohort_dim_scores entry. We patch the evidence directly.
    target_dim_lookup['freshness_activity'].evidence['recency_score'] = 80
    target_dim_lookup['freshness_activity'].evidence['instock_score'] = 80
    # Force the cohort distribution so home (at home_dim_normalized) is
    # within 2 points of the max - the new gate trips and a maintain
    # card is emitted instead of the publish-cadence rec.
    home_score = er.normalized.get('freshness_activity', 0)
    cohort_dim_scores['freshness_activity'] = [home_score - 5, home_score - 2, home_score]
    card = _freshness_card(
        home_menu=home_obj,
        cohort_menus=cohort,
        home_dim_normalized=er.normalized,
        cohort_dim_scores=cohort_dim_scores,
        target_dim_lookup=target_dim_lookup,
    )
    assert card is not None, 'expected a maintain card, got None'
    title = card['title'].lower()
    assert 'tighten' not in title, (
        f'expected publish-cadence rec to be suppressed, got: {card["title"]!r}'
    )
    assert card['estimated_impact'] < 1.0, (
        f'expected maintain impact (<1.0), got {card["estimated_impact"]}'
    )


def test_generate_cards_tags_action_vs_hygiene_tier():
    """#257: every card returned by generate_cards carries a 'tier'
    field. Cards with estimated_impact < 1.0 and severity != 'high'
    land in the 'hygiene' tier; everything else stays in 'action'."""
    home = _menu(dispensary_id='home', n_products=80)
    cohort_menus = [_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    er = score_run(home, cohort_menus)
    cards = generate_cards(er, home, cohort_menus)
    assert cards, 'fixture should produce at least one card'
    for card in cards:
        assert card.get('tier') in {'action', 'hygiene'}, (
            f"missing or invalid tier on card: {card}"
        )
        if (card.get('estimated_impact') or 0) >= 1.0 or card.get('severity') == 'high':
            assert card['tier'] == 'action', (
                f"expected action tier on high-impact card, got: {card}"
            )
        else:
            assert card['tier'] == 'hygiene', (
                f"expected hygiene tier on sub-1pt card, got: {card}"
            )


def test_over_priced_card_percent_matches_price_index_rounding():
    """Issue #304: when the action card says 'X% above cohort median',
    that X must match the price_index rendering for the same category.
    Both surfaces share the same median-of-medians helpers now; the
    test pins the contract so a future refactor can't drift them apart.
    """
    # Cohort: 5 stores at uniform $40/g flower => cohort median = 4000.
    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    # Home: $50/g flower => 25% above cohort median, parity elsewhere.
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5000, 'vape': 6000, 'edible': 3000},
    )

    card = _pricing_card_from(home, cohort)

    # Compute price_index the same way the executor does.
    from api.services.pipeline.executor import _price_index_by_category

    idx = _price_index_by_category(home, cohort)
    flower_index = idx['flower']['index']  # e.g. 125
    # The card claims "X% above cohort median"; X must == index - 100 to within rounding.
    card_premium = flower_index - 100
    # The card observation is free-form copy, but every premium-percent
    # phrasing must contain the matching integer.
    full = f'{card["observation"]} {card["title"]}'.lower()
    # Either "25%" or "25 percent" or similar - require the exact integer.
    assert f'{card_premium}%' in full or f'{card_premium} %' in full, (
        f"card premium copy must match price_index.flower index "
        f"({flower_index} => {card_premium}% above) but the card says: "
        f"{card['title']!r} / {card['observation']!r}"
    )


def test_every_card_carries_moves_protects_proof_number():
    """Issue #310: every action card emitted by generate_cards must
    carry the triad (moves_kpi, protects_kpi,
    proof_number). Without these, the FE renders a generic title and
    the operator can't decompose the rec to a manager-level task.

    Uses a real-ish home menu against a 5-store cohort so most
    generators fire.
    """
    from api.services.scoring.improvements import generate_cards
    from api.services.scoring.engine import run as score_run

    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000, 'vape': 6000, 'edible': 3000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 5800, 'vape': 6000, 'edible': 3000},
    )

    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)

    assert cards, 'expected at least one card from the test fixture'
    missing: list[str] = []
    for card in cards:
        dim = card.get('dimension')
        for field in ('moves_kpi', 'protects_kpi', 'proof_number'):
            if not card.get(field):
                missing.append(f'{dim}.{field}')
    assert not missing, (
        f"cards missing required #310 KPI fields: {missing}. "
        f"Either _KPI_BY_DIM needs an entry for the dimension or "
        f"_annotate_with_kpis was bypassed by a new dispatch path."
    )


def test_merchandising_card_renders_state_resolved_regulator():
    """Issue #305: the brand-pickup action copy must substitute the home
    store's actual regulator + rule cite instead of the legacy 'NJ Group
    B / NY OCM / etc' template. A Portland operator should see OLCC, not
    a New Jersey reference.

    Exercises ``_merchandising_card`` directly so the test focuses on
    the copy substitution and doesn't have to fight the dispatcher's
    impact-ranking + tier-trim that can drop the card from the top-7.
    """
    # Each cohort menu carries the same 30-brand pool, four of which
    # ('CohortHero{0..3}') appear in every store and form the missing-
    # brands list when the home doesn't carry them. Cohort median brand
    # count = 30; home matches at 30 so Gate 2 (over-assorted, threshold
    # cohort_median + 5) doesn't trip. Home has 150 SKUs across 30
    # brands so median_skus_per_brand = 5 (Gate 3 trips at >= 5 AND
    # brand_count < 30; brand_count = 30 keeps Gate 3 from firing).
    # 150 SKUs >= cohort 120 keeps Gate 4 (sub-scale) clear.
    cohort_pool = tuple(f'CohortHero{i}' for i in range(4)) + tuple(
        f'CohortFiller{i}' for i in range(26)
    )
    cohort = [
        _menu(dispensary_id=f'c{i}', n_products=120, brand_pool=cohort_pool)
        for i in range(5)
    ]
    indie_pool = tuple(f'Indie{i}' for i in range(30))
    home = _menu(dispensary_id='home', n_products=150, brand_pool=indie_pool)
    er = score_run(home, cohort)

    common_kwargs = {
        'home_menu': home,
        'cohort_menus': cohort,
        'home_dim_normalized': dict(er.normalized),
        'cohort_dim_scores': {},
        'target_dim_lookup': {d.dimension: d for d in er.dimensions},
    }

    or_card = _merchandising_card(home_state='OR', **common_kwargs)
    assert or_card is not None
    assert 'OLCC' in or_card['action']
    assert 'NJ Group B' not in or_card['action']

    nj_card = _merchandising_card(home_state='NJ', **common_kwargs)
    assert nj_card is not None
    assert 'NJ CRC' in nj_card['action']
    assert 'OLCC' not in nj_card['action']

    # Missing home_state falls back to the conservative phrase rather
    # than a hardcoded state name.
    fallback_card = _merchandising_card(**common_kwargs)
    assert fallback_card is not None
    assert 'your state regulator' in fallback_card['action']
    assert 'NJ Group B' not in fallback_card['action']


def test_saturated_flower_floor_card_fires_when_home_priced_below_cohort():
    """Issue #313: in saturated markets, a home flower price below 95
    relative to the cohort emits a Flower-Floor card warning about
    margin damage masked by symmetric pricing-competitiveness scoring.
    """
    from api.services.scoring.improvements import _saturated_flower_floor_card

    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 3400},  # 15% under cohort
    )
    card = _saturated_flower_floor_card(
        home_menu=home,
        cohort_menus=cohort,
        market_tier='saturated',
    )
    assert card is not None
    assert card['dimension'] == 'pricing_competitiveness'
    assert 'below cohort' in card['title'].lower()
    assert '280E' in card['observation']
    assert 'gm + buyer' in card['action'].lower()


def test_saturated_flower_floor_card_suppressed_when_above_95():
    """When home flower sits within 5% of cohort (price index >= 95),
    the floor risk is in the noise - the card must NOT fire.
    """
    from api.services.scoring.improvements import _saturated_flower_floor_card

    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 4000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 3900},  # ~2.5% under, price_index 97.5
    )
    card = _saturated_flower_floor_card(
        home_menu=home,
        cohort_menus=cohort,
        market_tier='saturated',
    )
    assert card is None


def test_saturated_flower_floor_card_suppressed_in_emerging_market():
    """The card is a saturated-market warning; emerging markets (NJ,
    NY) have legitimately moving medians and below-cohort pricing can
    be a deliberate share-grab. Returns None for non-saturated tiers.
    """
    from api.services.scoring.improvements import _saturated_flower_floor_card

    cohort = [
        _priced_menu(
            dispensary_id=f'c{i}',
            category_prices_cents={'flower': 5000},
        )
        for i in range(5)
    ]
    home = _priced_menu(
        dispensary_id='home',
        category_prices_cents={'flower': 4000},  # 20% under
    )
    for tier in ('emerging', 'new', 'mature', 'unknown', None):
        card = _saturated_flower_floor_card(
            home_menu=home,
            cohort_menus=cohort,
            market_tier=tier,
        )
        assert card is None, f'expected None for tier={tier!r}, got {card}'


def test_brand_concentration_cards_fire_for_high_and_critical_bands():
    """Issue #287: every high (>=35%) or critical (>=50%) row in the
    brand_concentration extras panel must produce a first-class action
    card so operators see vendor-dependence at action-plan altitude.

    Issue #334: fixture sized to >=20 SKUs/category to clear the
    card-emission floor that filters statistical-noise concentrations.
    """
    from api.services.scoring.improvements import _brand_concentration_cards

    # Concentrate menu: 25 SKUs total, 15 from 'SAMPLEVAPE' = 60% (critical).
    products = []
    for i in range(15):
        products.append(NormalizedProduct(
            id=f'p{i}', name=f'SAMPLEVAPE Cart {i}', brand='SAMPLEVAPE',
            category='concentrate', size='1g', price_cents=4000,
            thc_pct=75.0, description='live resin',
            image_url='https://x/p.png', in_stock=True,
        ))
    for i in range(10):
        products.append(NormalizedProduct(
            id=f'q{i}', name=f'Other Cart {i}', brand=f'Brand{i}',
            category='concentrate', size='1g', price_cents=4000,
            thc_pct=75.0, description='live resin',
            image_url='https://x/p.png', in_stock=True,
        ))
    menu = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )
    cards = _brand_concentration_cards(home_menu=menu)
    assert len(cards) == 1
    card = cards[0]
    assert 'samplevape' in card['title'].lower()
    assert 'concentrate' in card['title'].lower()
    assert card['estimated_impact'] >= 3.0
    assert 'balance-sheet risk' in card['observation']
    assert 'buyer' in card['action'].lower()


def test_brand_concentration_cards_ignore_watch_band():
    """Watch-band rows (25-35%) belong in the deeper panel, not the
    action plan. The card generator must skip them so the headline
    plan isn't crowded with low-urgency vendor-DD nudges.
    """
    from api.services.scoring.improvements import _brand_concentration_cards

    # 10 SKUs total, 3 from 'Example Banner' = 30% (watch band).
    products = []
    for i in range(3):
        products.append(NormalizedProduct(
            id=f'p{i}', name=f'Example Banner SKU {i}', brand='Example Banner',
            category='flower', size='3.5g', price_cents=4500,
            thc_pct=22.0, description='blue dream',
            image_url='https://x/p.png', in_stock=True,
        ))
    for i in range(7):
        products.append(NormalizedProduct(
            id=f'q{i}', name=f'Other SKU {i}', brand=f'Brand{i}',
            category='flower', size='3.5g', price_cents=4500,
            thc_pct=22.0, description='blue dream',
            image_url='https://x/p.png', in_stock=True,
        ))
    menu = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )
    cards = _brand_concentration_cards(home_menu=menu)
    assert cards == []


def test_fragmented_clusters_card_fires_when_tier_band_flags_fragmentation():
    """Issue #298: when a tier-band basket reports verdict='fragmented'
    with an indistinguishable cluster, the action plan must name the
    cluster (price range, SKU count) and a consolidation target rather
    than just a generic 'fill mid-tier' rec.

    Setup: cohort with clear three-band ladder on flower 3.5g; home
    parks 5 SKUs in a tight $35-37 cluster which triggers fragmented.
    """
    from api.services.scoring.improvements import _fragmented_clusters_card

    cohort = []
    # Cohort: 6 flower 3.5g SKUs per store with prices spread across
    # value (20-25) / mid (35-40) / top (55-60) so k-means produces
    # three distinct bands.
    for ci in range(5):
        prices = [2000, 2500, 3500, 4000, 5500, 6000]
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(
                NormalizedProduct(
                    id=f'c{ci}-{i}', name=f'Bud {i}', brand=f'B{i}',
                    category='flower', size='3.5g', price_cents=p,
                    thc_pct=22.0, description='lab tested',
                    image_url='https://x.png', in_stock=True,
                )
                for i, p in enumerate(prices)
            ),
        ))
    # Home: cluster of 5 SKUs at $35-37 (mid band, tight window).
    home_products = [
        NormalizedProduct(
            id=f'h{i}', name=f'Bud {i}', brand=f'HomeBrand{i}',
            category='flower', size='3.5g',
            price_cents=3500 + i * 50, thc_pct=22.0,
            description='lab tested',
            image_url='https://x.png', in_stock=True,
        )
        for i in range(5)
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    card = _fragmented_clusters_card(home_menu=home, cohort_menus=cohort)
    assert card is not None
    # Names the cluster range + SKU count
    assert '$35' in card['observation']
    assert 'Cut Candidates panel' in card['action']
    assert card['estimated_impact'] >= 3.0


def test_fragmented_clusters_card_handles_single_price_cluster():
    """Issue #353: when every SKU in a cluster sits at the EXACT same price,
    the card rendered a degenerate '$60.00-$60.00' range and advised 'keep the
    cheapest as anchor and the most expensive as the ceiling' - meaningless
    when cheapest == most expensive (for example, every SKU at
    $60). The card must show the single-price phrasing and give advice that
    makes sense for one price point (differentiate into a ladder or thin the
    block), not the anchor/ceiling/cut-the-middle copy."""
    from api.services.scoring.improvements import _fragmented_clusters_card

    cohort = []
    for ci in range(5):
        prices = [2000, 2500, 3500, 4000, 5500, 6000]
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(
                NormalizedProduct(
                    id=f'c{ci}-{i}', name=f'Bud {i}', brand=f'B{i}',
                    category='flower', size='3.5g', price_cents=p,
                    thc_pct=22.0, description='lab tested',
                    image_url='https://x.png', in_stock=True,
                )
                for i, p in enumerate(prices)
            ),
        ))
    # Home: 6 SKUs ALL at exactly $35 (zero-spread mid-band cluster).
    home_products = [
        NormalizedProduct(
            id=f'h{i}', name=f'Bud {i}', brand=f'HomeBrand{i}',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0, description='lab tested',
            image_url='https://x.png', in_stock=True,
        )
        for i in range(6)
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    card = _fragmented_clusters_card(home_menu=home, cohort_menus=cohort)
    assert card is not None
    blob = f"{card['observation']} {card['action']}"
    # No degenerate $X-$X range.
    assert '$35.00-$35.00' not in blob, f'degenerate range in: {blob!r}'
    # Single-price phrasing: names the one price clearly.
    assert 'at $35.00' in card['observation'], (
        f'expected single-price phrasing; got: {card["observation"]!r}'
    )
    # Advice must not tell them to keep cheapest-as-anchor / most-expensive-as-
    # ceiling when there is only one price.
    low = card['action'].lower()
    assert not ('cheapest' in low and 'ceiling' in low), (
        f'anchor/ceiling advice invalid for a single-price cluster: {card["action"]!r}'
    )


def test_missing_anchor_card_fires_when_three_baskets_lose_top_band():
    """Issue #298: when 3+ flagship baskets show missing_anchor, emit
    a single architectural card instead of three separate per-basket
    cards. Below the 3-basket threshold the finding stays in the
    deeper panel only.
    """
    from api.services.scoring.improvements import _missing_anchor_card

    # Cohort: value/mid/top across multiple basket types so tier-band
    # builds bands and home's all-mid menu shows missing_anchor on each.
    cohort = []
    cohort_plan = (
        ('flower', '3.5g', [2000, 2500, 3500, 4000, 5500, 6000]),
        ('vape', '0.5g', [2500, 3000, 4000, 4500, 6500, 7000]),
        ('vape', '1g', [4000, 4500, 6000, 6500, 8500, 9000]),
        ('edible', '100mg', [1500, 1700, 2500, 2700, 4000, 4500]),
        ('preroll', '1g', [1000, 1200, 1500, 1700, 2500, 3000]),
    )
    for ci in range(5):
        products = []
        for category, size, prices in cohort_plan:
            for i, p in enumerate(prices):
                products.append(NormalizedProduct(
                    id=f'c{ci}-{category}-{i}', name=f'{category} {i}',
                    brand=f'B{i}', category=category, size=size,
                    price_cents=p, thc_pct=22.0,
                    description='lab tested',
                    image_url='https://x.png', in_stock=True,
                ))
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        ))
    # Home: value + mid only across every basket - no top-band SKUs.
    home_products = []
    for category, size, prices in cohort_plan:
        for i, p in enumerate(prices[:4]):  # drop the top-band prices
            home_products.append(NormalizedProduct(
                id=f'h-{category}-{i}', name=f'home {category} {i}',
                brand=f'HomeB{i}', category=category, size=size,
                price_cents=p, thc_pct=22.0,
                description='lab tested',
                image_url='https://x.png', in_stock=True,
            ))
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    card = _missing_anchor_card(home_menu=home, cohort_menus=cohort)
    assert card is not None
    assert 'top-shelf anchor' in card['title'].lower()
    assert 'aspiration' in card['observation'].lower()
    assert card['estimated_impact'] >= 3.5


def test_missing_anchor_card_suppressed_with_fewer_than_three_baskets():
    """A single missing_anchor basket stays in the deeper panel only;
    the architectural card requires the structural failure to repeat
    across at least 3 baskets.
    """
    from api.services.scoring.improvements import _missing_anchor_card

    # Cohort: just one basket (flower 3.5g). Even if home has missing
    # anchor there, the card must NOT fire because basket count < 3.
    cohort_prices = [2000, 2500, 3500, 4000, 5500, 6000]
    cohort = []
    for ci in range(5):
        products = [
            NormalizedProduct(
                id=f'c{ci}-{i}', name=f'Bud {i}', brand=f'B{i}',
                category='flower', size='3.5g', price_cents=p,
                thc_pct=22.0, description='lab tested',
                image_url='https://x.png', in_stock=True,
            )
            for i, p in enumerate(cohort_prices)
        ]
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        ))
    home_products = [
        NormalizedProduct(
            id=f'h{i}', name=f'Bud {i}', brand=f'HomeB{i}',
            category='flower', size='3.5g',
            price_cents=p, thc_pct=22.0,
            description='lab tested',
            image_url='https://x.png', in_stock=True,
        )
        for i, p in enumerate(cohort_prices[:4])  # no top-band
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    card = _missing_anchor_card(home_menu=home, cohort_menus=cohort)
    assert card is None


def test_annotate_with_kpis_splits_analyst_hours_from_data_window():
    """Issue #314: every emitted card carries analyst_hours (focused
    work) AND data_window_days (calendar wait) so the Workload Reality
    Check can sum focused work without rolling sell-through windows
    into the total.
    """
    from api.services.scoring.improvements import _annotate_with_kpis

    pricing = _annotate_with_kpis({'dimension': 'pricing_competitiveness'})
    # 1 week duration -> 5 focused hours, 7 days of calendar window.
    assert pricing['analyst_hours'] == 5
    assert pricing['data_window_days'] == 7

    breadth = _annotate_with_kpis({'dimension': 'catalog_breadth'})
    # 4-12 weeks duration -> 35 focused hours, 56-day calendar window.
    assert breadth['analyst_hours'] == 35
    assert breadth['data_window_days'] == 56


def test_workload_total_excludes_data_window_minutes():
    """Issue #314: the price-audit case the wave-2 review flagged - a
    '1 week' pricing card carries a 30-day data window for the sell-
    through report, but the Workload Reality Check must only count
    the operator's focused desk time, not the calendar wait.
    """
    from api.services.scoring.improvements import (
        _data_window_days_for_card,
        _focused_hours_for_card,
    )

    pricing_card = {'dimension': 'pricing_competitiveness'}
    hours = _focused_hours_for_card(pricing_card)
    window = _data_window_days_for_card(pricing_card)
    # Focused work is small (5h); calendar window is days, not hours.
    assert hours == 5
    assert window == 7
    # The two values must never be in the same unit; the FE renders
    # them in separate slots.
    assert hours < window  # 5 hours of labor < 7-day data window


def test_now_bucket_caps_at_one_card_per_owner():
    """Issue #311: when two top-impact cards share a primary owner
    (e.g., both 'Buyer'-owned), only the highest-impact lands in NOW.
    The second card spills to NEXT so the action plan stays capacity-
    feasible at week 1.
    """
    from api.services.scoring.improvements import _assign_now_next_later

    cards = [
        {
            'dimension': 'pricing_competitiveness',  # Buyer-owned
            'estimated_impact': 5.0,
            'analyst_hours': 5,
            'tier': 'action',
        },
        {
            'dimension': 'merchandising',  # Buyer-owned
            'estimated_impact': 4.0,
            'analyst_hours': 25,
            'tier': 'action',
        },
        {
            'dimension': 'metadata_completeness',  # Inventory-owned
            'estimated_impact': 3.0,
            'analyst_hours': 10,
            'tier': 'action',
        },
    ]
    _assign_now_next_later(cards)
    buckets = {c['dimension']: c['bucket'] for c in cards}
    # Highest-impact Buyer card lands NOW; second Buyer card spills.
    assert buckets['pricing_competitiveness'] == 'now'
    assert buckets['merchandising'] == 'next'
    # Different owner -> still fits NOW.
    assert buckets['metadata_completeness'] == 'now'


def test_now_bucket_caps_at_three_cards_total():
    """Even when every owner is unique, NOW maxes out at 3 cards so
    the operator can hold the week-1 sequence in their head.
    """
    from api.services.scoring.improvements import _assign_now_next_later

    # Four cards across four different owners.
    cards = [
        {'dimension': 'pricing_competitiveness', 'estimated_impact': 5.0,
         'analyst_hours': 5, 'tier': 'action'},
        {'dimension': 'metadata_completeness', 'estimated_impact': 4.5,
         'analyst_hours': 10, 'tier': 'action'},
        {'dimension': 'polish_hygiene', 'estimated_impact': 4.0,
         'analyst_hours': 10, 'tier': 'action'},
        {'dimension': 'content_quality', 'estimated_impact': 3.5,
         'analyst_hours': 5, 'tier': 'action'},
    ]
    _assign_now_next_later(cards)
    buckets = [c['bucket'] for c in cards]
    assert buckets.count('now') == 3
    assert buckets.count('next') == 1


def test_now_bucket_caps_at_thirty_focused_hours():
    """NOW total stays under one owner-week per owner (3 owners * 10h
    = 30h max). A heavy 35-hour catalog_breadth card can't fit on its
    own; lighter cards land NOW first and the heavy one spills.
    """
    from api.services.scoring.improvements import _assign_now_next_later

    cards = [
        # Top impact but 35 focused hours - bigger than the 30h NOW budget.
        {'dimension': 'catalog_breadth', 'estimated_impact': 6.0,
         'analyst_hours': 35, 'tier': 'action'},
        {'dimension': 'pricing_competitiveness', 'estimated_impact': 5.0,
         'analyst_hours': 5, 'tier': 'action'},
        {'dimension': 'metadata_completeness', 'estimated_impact': 4.5,
         'analyst_hours': 10, 'tier': 'action'},
    ]
    _assign_now_next_later(cards)
    buckets = {c['dimension']: c['bucket'] for c in cards}
    # Heavy card alone exceeds 30h budget -> spills to NEXT.
    assert buckets['catalog_breadth'] == 'next'
    # Lighter cards land NOW.
    assert buckets['pricing_competitiveness'] == 'now'
    assert buckets['metadata_completeness'] == 'now'


def test_hygiene_tier_always_lands_in_later_bucket():
    """Hygiene-tier cards are background maintenance regardless of
    their impact, so the bucket assignment always returns 'later' for
    them - they never compete for NOW slots.
    """
    from api.services.scoring.improvements import _assign_now_next_later

    cards = [
        {'dimension': 'pricing_competitiveness', 'estimated_impact': 0.5,
         'analyst_hours': 5, 'tier': 'hygiene'},
        {'dimension': 'metadata_completeness', 'estimated_impact': 0.5,
         'analyst_hours': 10, 'tier': 'hygiene'},
    ]
    _assign_now_next_later(cards)
    assert all(c['bucket'] == 'later' for c in cards)


def test_displaces_field_attaches_to_add_sku_dimensions():
    """Issue #309: every card on an add-SKU dimension (merchandising,
    catalog_breadth) carries a `displaces` field so the operator sees
    the cut discipline next to the add. Quality / hygiene dimensions
    describe edits to existing SKUs and must NOT carry the field.
    """
    from api.services.scoring.improvements import _annotate_with_kpis

    breadth = _annotate_with_kpis({
        'dimension': 'catalog_breadth',
        'title': 'Stock beverages to round out your catalog',
        'action': 'Source 5-10 beverage SKUs across mid- and top-tier.',
    })
    assert breadth.get('displaces')
    assert 'paired SKU cut' in breadth['displaces']
    assert 'Cut Candidates panel' in breadth['displaces']

    merch = _annotate_with_kpis({
        'dimension': 'merchandising',
        'title': 'Rebuild your top-shelf anchor across flagship baskets',
        'action': 'Source one credible top-shelf SKU per affected basket.',
    })
    assert merch.get('displaces')


def test_displaces_field_omitted_from_quality_and_hygiene_dimensions():
    """A polish-hygiene card (replace placeholder images) is an edit
    to existing SKUs, not an add. The displaces line would read as
    nonsense - omit it.
    """
    from api.services.scoring.improvements import _annotate_with_kpis

    polish = _annotate_with_kpis({
        'dimension': 'polish_hygiene',
        'title': 'Replace placeholder images',
        'action': 'Swap 20+ placeholder images for real product photos.',
    })
    assert 'displaces' not in polish

    metadata = _annotate_with_kpis({
        'dimension': 'metadata_completeness',
        'title': 'Add product weights to 1250 SKUs',
        'action': 'Map your POS weight field into the menu size column.',
    })
    assert 'displaces' not in metadata

    pricing = _annotate_with_kpis({
        'dimension': 'pricing_competitiveness',
        'title': 'Audit top-20 flower SKUs',
        'action': 'Pull sell-through and adjust to cohort median.',
    })
    assert 'displaces' not in pricing


def test_displaces_field_not_duplicated_when_action_already_names_cut():
    """The merchandising brand-pickup card embeds the cut discipline
    directly in its action body. Decorating it with a second
    'Fund with...' displaces line would read as duplicated copy.
    """
    from api.services.scoring.improvements import _annotate_with_kpis

    brand_pickup = _annotate_with_kpis({
        'dimension': 'merchandising',
        'title': 'Surface 5 cohort-majority brands',
        'action': (
            'Theme for the Buyer. The Buyer should identify a paired SKU '
            'cut from the existing tail per the "fund every add with a '
            'cut" rule.'
        ),
    })
    # No displaces field because the action already names the cut.
    assert 'displaces' not in brand_pickup


def test_displaces_omitted_when_card_declares_adds_skus_false():
    """Issue #337: cards in add-SKU dimensions can opt out of the
    displaces line via ``adds_skus: False`` when the mechanic is
    relationship/exclusivity work rather than a gross add."""
    from api.services.scoring.improvements import _annotate_with_kpis

    exclusivity = _annotate_with_kpis({
        'dimension': 'merchandising',
        'title': 'Maintain 93-brand assortment with rotating exclusives',
        'action': (
            'Negotiate a 30-day exclusive on one new SKU per quarter '
            'from your top-3 brands by velocity.'
        ),
        'adds_skus': False,
    })
    assert 'displaces' not in exclusivity


def test_displaces_default_behavior_preserved_when_adds_skus_omitted():
    """Backwards-compat: cards that don't declare adds_skus keep
    receiving the displaces line on add-SKU dimensions."""
    from api.services.scoring.improvements import _annotate_with_kpis

    card = _annotate_with_kpis({
        'dimension': 'merchandising',
        'title': 'Surface 5 cohort-majority brands',
        'action': 'Add 5 cohort-majority brands to the next walk.',
    })
    assert card.get('displaces')


def test_calendar_peak_card_fires_when_concentrate_understocked_before_710():
    """Issue #318: when 7/10 sits 4-12 weeks out and the home's
    concentrate SKU count is below 70% of cohort average, surface a
    build-before-peak card naming the category and the commit window.
    """
    from unittest.mock import patch
    from datetime import date as _date

    from api.services.scoring.improvements import _calendar_peak_category_card

    # 7/10 = July 10. Pick May 15 so the next peak is 7/10 ~8 weeks out.
    pinned_date = _date(2026, 5, 15)

    cohort = []
    for ci in range(5):
        products = [
            NormalizedProduct(
                id=f'c{ci}-conc-{i}', name=f'Cart {i}', brand=f'B{i}',
                category='concentrate', size='1g', price_cents=4000,
                thc_pct=80.0, description='live resin',
                image_url='https://x.png', in_stock=True,
            )
            for i in range(10)  # 10 concentrate SKUs each
        ]
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        ))
    # Home: only 2 concentrate SKUs vs cohort avg 10 (20% of average).
    home_products = [
        NormalizedProduct(
            id=f'h-conc-{i}', name=f'Home Cart {i}', brand=f'HomeBrand{i}',
            category='concentrate', size='1g', price_cents=4000,
            thc_pct=80.0, description='live resin',
            image_url='https://x.png', in_stock=True,
        )
        for i in range(2)
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    with patch('api.services.scoring.improvements.date') as mock_date:
        mock_date.today.return_value = pinned_date
        card = _calendar_peak_category_card(
            home_menu=home, cohort_menus=cohort,
        )
    assert card is not None
    assert '7/10' in card['title']
    assert 'concentrate' in card['title'].lower()
    # Names the home count vs cohort avg.
    assert '2' in card['observation']
    assert 'oil-day' in card['observation'].lower() or 'concentrate' in card['observation'].lower()
    assert card['estimated_impact'] >= 3.0


def test_calendar_peak_card_suppressed_when_home_at_cohort_avg():
    """Home stocking >= 70% of the cohort average doesn't need a
    build-before-peak nudge - the card stays silent.
    """
    from unittest.mock import patch
    from datetime import date as _date

    from api.services.scoring.improvements import _calendar_peak_category_card

    pinned_date = _date(2026, 5, 15)
    cohort = []
    for ci in range(5):
        products = [
            NormalizedProduct(
                id=f'c{ci}-conc-{i}', name=f'Cart {i}', brand=f'B{i}',
                category='concentrate', size='1g', price_cents=4000,
                thc_pct=80.0, description='live resin',
                image_url='https://x.png', in_stock=True,
            )
            for i in range(10)
        ]
        cohort.append(NormalizedMenu(
            dispensary_id=f'c{ci}', source='csv',
            read_at=datetime.now(timezone.utc),
            products=tuple(products),
        ))
    # Home: 8 concentrate SKUs (80% of cohort average).
    home_products = [
        NormalizedProduct(
            id=f'h-conc-{i}', name=f'Home Cart {i}', brand=f'HomeBrand{i}',
            category='concentrate', size='1g', price_cents=4000,
            thc_pct=80.0, description='live resin',
            image_url='https://x.png', in_stock=True,
        )
        for i in range(8)
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    with patch('api.services.scoring.improvements.date') as mock_date:
        mock_date.today.return_value = pinned_date
        card = _calendar_peak_category_card(
            home_menu=home, cohort_menus=cohort,
        )
    assert card is None


def test_generate_cards_attaches_csv_predicted_count_matching_filter_affected():
    """Issue #326: every card whose dimension is exportable must carry
    csv_predicted_count, and that count must equal what filter_affected
    would return at download time. Mismatch breaks the FE hide-button
    contract and reproduces the trust collapse the wave-2 review
    flagged (card promises N SKUs, CSV returns 0).
    """
    from api.services.scoring.csv_export import (
        filter_affected,
        gap_kind_for_card,
    )
    from api.services.scoring.engine import run as score_run
    from api.services.scoring.improvements import (
        _home_products_for_filter,
        generate_cards,
    )

    # Cohort + home: classic 'missing brand on most SKUs' fixture so
    # the metadata card fires with a real brand-gap count.
    cohort = [_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    home = _menu(dispensary_id='home', n_products=60, has_brand=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)

    products = _home_products_for_filter(home)
    exportable_cards = [c for c in cards if gap_kind_for_card(c) is not None]
    assert exportable_cards, 'expected at least one exportable card on the fixture'
    for card in exportable_cards:
        gap_kind = gap_kind_for_card(card)
        expected = len(filter_affected(products, gap_kind))
        actual = card.get('csv_predicted_count')
        assert actual == expected, (
            f"csv_predicted_count mismatch on dim={card.get('dimension')!r} "
            f"gap_kind={gap_kind}: card says {actual}, filter_affected says "
            f"{expected}"
        )


def test_csv_predicted_count_absent_on_non_exportable_cards():
    """Strategic cards (saturated flower-floor, peak-build, etc.) don't
    map to a per-SKU exporter. Those cards must NOT carry
    csv_predicted_count so the FE keeps hiding the Download CSV
    button (the same affordance the FE already gates on
    EXPORTABLE_DIMENSIONS).
    """
    from api.services.scoring.csv_export import gap_kind_for_card
    from api.services.scoring.engine import run as score_run
    from api.services.scoring.improvements import generate_cards

    cohort = [_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    home = _menu(dispensary_id='home', n_products=60)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    for card in cards:
        if gap_kind_for_card(card) is None:
            assert 'csv_predicted_count' not in card, (
                f"non-exportable card ({card.get('dimension')!r}, "
                f"title={card.get('title')!r}) should not carry "
                f"csv_predicted_count"
            )


# ---------------------------------------------------------------------------
# Issue #336: scoped vs backlog count on content / image cards
# ---------------------------------------------------------------------------


def test_content_card_scopes_title_when_backlog_exceeds_target(cohort):
    """Issue #336: a large backlog must surface the scoped week-1 target
    in the title with the full backlog in parens. Three numbers - title,
    action body, proof_number - must all reflect the SAME scoped target
    (top-30) so a GM doesn't read 'write 400 descriptions' on the
    card title and 'top-30 SKUs' in the action body.
    """
    home = _menu(dispensary_id='home', n_products=400, has_description=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    content_cards = [c for c in cards if c['dimension'] == 'content_quality']
    assert content_cards, 'expected a content_quality card'
    card = content_cards[0]
    assert card.get('scoped_count') == 30, (
        f'expected scoped_count=30, got {card.get("scoped_count")!r}'
    )
    assert card.get('backlog_count') == 400, (
        f'expected backlog_count=400, got {card.get("backlog_count")!r}'
    )
    title = card['title']
    assert 'top-30' in title, (
        f'expected scoped target in title, got {title!r}'
    )
    assert '400 in backlog' in title, (
        f'expected backlog count in parens, got {title!r}'
    )
    assert 'top-30' in card['action'], (
        f'action body must name the same scoped target, got {card["action"]!r}'
    )


def test_content_card_renders_plain_title_when_backlog_within_scope(cohort):
    """Issue #336: when the gap is already within the week target, the
    title must NOT fake a backlog. Writing 'top-30 (8 in backlog)' on an
    8-SKU shop reads as a templating bug.
    """
    products = [
        NormalizedProduct(
            id=f'home-p{i}', name=f'Sour Diesel {i}', brand='Example Banner',
            category='flower', size='3.5g',
            price_cents=3500, thc_pct=22.0, description=None,
            image_url='https://x/p.png', in_stock=True,
        )
        for i in range(8)
    ]
    home = NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    content_cards = [c for c in cards if c['dimension'] == 'content_quality']
    assert content_cards
    card = content_cards[0]
    title = card['title']
    assert 'in backlog' not in title, (
        f'small backlog should not render the parens, got {title!r}'
    )
    assert '8' in title
    assert card.get('scoped_count') == 8
    assert card.get('backlog_count') == 8


def test_polish_card_scopes_title_when_backlog_exceeds_target(cohort):
    """Issue #336: a large image backlog must surface the scoped target
    (top-20) in the title with the full backlog in parens:
    'top-20 (120 in backlog)', not 'Replace 120 product images'.
    """
    home = _menu(dispensary_id='home', n_products=120, has_image=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    polish_cards = [c for c in cards if c['dimension'] == 'polish_hygiene']
    assert polish_cards
    card = polish_cards[0]
    assert card.get('scoped_count') == 20
    assert card.get('backlog_count') == 120
    title = card['title']
    assert 'top-20' in title, f'expected scoped target, got {title!r}'
    assert '120 in backlog' in title, f'expected backlog in parens, got {title!r}'
    assert 'top-20' in card['action']


def test_csv_predicted_count_matches_scoped_target_when_card_is_scoped(cohort):
    """Issue #336: csv_predicted_count must equal scoped_count for cards
    that declare one (so the FE hide-button gate and the CSV endpoint
    truncation stay in lock-step). backlog_count carries the full gap
    for the GM's context.
    """
    home = _menu(dispensary_id='home', n_products=400, has_description=False)
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    scoped_cards = [c for c in cards if 'scoped_count' in c]
    assert scoped_cards, 'fixture should produce at least one scoped card'
    for card in scoped_cards:
        scoped = card['scoped_count']
        assert card['csv_predicted_count'] == min(scoped, card['backlog_count'])


def test_csv_endpoint_truncates_to_scoped_count_when_card_is_scoped():
    """Issue #336: when the action card declares a scoped_count, the
    CSV endpoint hands back only the prioritized subset - not the full
    backlog. This is the integration-level guarantee that 'csv_predicted_count
    matches what the CSV exports' stays true.
    """
    from api.services.scoring.csv_export import (
        filter_affected,
        gap_kind_for_card,
    )
    from api.services.scoring.improvements import _home_products_for_filter

    cohort_menus = [_menu(dispensary_id=f'c{i}', n_products=80) for i in range(5)]
    home = _menu(dispensary_id='home', n_products=200, has_description=False)
    er = score_run(home, cohort_menus)
    cards = generate_cards(er, home, cohort_menus)
    content_cards = [c for c in cards if c['dimension'] == 'content_quality']
    assert content_cards
    card = content_cards[0]
    products = _home_products_for_filter(home)
    affected = filter_affected(products, gap_kind_for_card(card))
    # The router applies the same truncation pattern as the export endpoint.
    scoped = card['scoped_count']
    truncated = affected[:scoped]
    assert len(truncated) == card['csv_predicted_count']
    assert len(truncated) <= scoped
    assert len(affected) == card['backlog_count']


# ---------------------------------------------------------------------------
# Issue #335: card-template-specific proof_number and protects_kpi.
# ---------------------------------------------------------------------------


def test_merchandising_cards_carry_distinct_proof_numbers(cohort):
    """Issue #335: when multiple merchandising cards fire in one report, each card's proof_number must come from its
    per-template registry, not the dimension default. A GM reading the
    top-shelf anchor proof on a cluster-collapse card reads as a
    templating bug.
    """
    # Build a home with: missing brands, missing top-band, fragmented
    # mid-tier clusters. This is the multi-card merchandising surface
    # from the wave-3 NJ review.
    home_products = []
    # 2 value-tier flower SKUs (below cohort top)
    for i in range(2):
        home_products.append(
            NormalizedProduct(
                id=f'home-vf{i}', name=f'Cheap Flower {i}', brand='NoName',
                category='flower', size='3.5g',
                price_cents=2500, thc_pct=20.0,
                description='budget flower for value shoppers',
                image_url='https://x/v.png', in_stock=True,
            )
        )
    # 4 mid-tier clustered flower SKUs (indistinguishable)
    for i in range(4):
        home_products.append(
            NormalizedProduct(
                id=f'home-mf{i}', name=f'Mid Flower {i}', brand='NoName',
                category='flower', size='3.5g',
                price_cents=4500 + i, thc_pct=22.0,
                description='mid flower description for the cluster',
                image_url='https://x/m.png', in_stock=True,
            )
        )
    home = NormalizedMenu(
        dispensary_id='home',
        source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(home_products),
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    merch_cards = [c for c in cards if c['dimension'] == 'merchandising']
    assert len(merch_cards) >= 2, (
        f'fixture should produce 2+ merchandising cards, got {len(merch_cards)}'
    )
    # Every merchandising card declares a card_template.
    templates = [c.get('card_template') for c in merch_cards]
    assert all(t for t in templates), (
        f'expected card_template on every merch card, got {templates}'
    )
    # And proof_numbers must differ across templates that fire together.
    proofs = {c.get('proof_number') for c in merch_cards}
    assert len(proofs) == len(merch_cards), (
        f'expected distinct proof_numbers per template, '
        f'got duplicates: {[c.get("proof_number") for c in merch_cards]}'
    )


def test_exclusivity_card_does_not_inherit_anchor_proof(cohort):
    """Issue #335: the exclusivity card (maintain N-
    brand assortment with rotating exclusives) used to inherit the
    merchandising default proof ('top-shelf anchor in 3+ baskets'),
    which has nothing to do with exclusivity negotiations.
    """
    # Cohort with 4 brands; home carries every brand so the maintain
    # exclusivity branch fires.
    home = _menu(dispensary_id='home', n_products=80)  # has every brand
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)
    merch_cards = [c for c in cards if c['dimension'] == 'merchandising']
    exclusivity = [
        c for c in merch_cards
        if c.get('card_template') == 'merchandising:exclusivity'
    ]
    assert exclusivity, (
        f'expected an exclusivity card; got templates: '
        f'{[c.get("card_template") for c in merch_cards]}'
    )
    proof = exclusivity[0].get('proof_number') or ''
    assert 'exclusive' in proof.lower(), (
        f'exclusivity proof_number must name the exclusivity mechanic, '
        f'got: {proof!r}'
    )
    assert 'top-shelf anchor' not in proof.lower()
    # And the protects_kpi names the relationship lever, not price-band balance.
    protects = exclusivity[0].get('protects_kpi') or ''
    assert 'price-band' not in protects.lower(), (
        f'exclusivity protects_kpi must reflect the relationship lever, '
        f'got: {protects!r}'
    )


def test_dimension_default_still_applies_when_no_template_declared():
    """Issue #335: a card without card_template falls back to the
    per-dimension default so legacy generators keep working without
    every dim being touched.
    """
    from api.services.scoring.improvements import _annotate_with_kpis

    enriched = _annotate_with_kpis({
        'dimension': 'metadata_completeness',
        'title': 'Test card',
        'action': 'Test action',
        'estimated_impact': 2.0,
    })
    assert enriched['proof_number'] == (
        '90% of new SKUs ship with size + brand by end of week 1'
    )


def test_card_template_overrides_dimension_default():
    """Issue #335: when both apply, per-template wins."""
    from api.services.scoring.improvements import _annotate_with_kpis

    enriched = _annotate_with_kpis({
        'dimension': 'merchandising',
        'card_template': 'merchandising:cluster_collapse',
        'title': 'Test cluster card',
        'action': 'Cut redundant SKUs',
        'estimated_impact': 3.0,
    })
    assert 'redundant SKUs' in enriched['proof_number'], (
        f'expected cluster_collapse proof, got: {enriched["proof_number"]!r}'
    )


# ---------------------------------------------------------------------------
# Issue #354: Market Scan card polish - denominator / dedup / data-driven /
# zero-clause fixes found auditing one report.
# ---------------------------------------------------------------------------


def test_brand_concentration_card_uses_full_category_denominator():
    """Issue #354 (H1): the brand-concentration card denominator must count
    ALL SKUs in the category (branded + unbranded), not just branded ones.

    The extras panel counts only branded SKUs, which can double the share.
    """
    from api.services.scoring.improvements import _brand_concentration_cards

    products = []
    # 30 branded concentrate SKUs from one dominant brand. Against the
    # branded-only denominator (30 / 40 = 75%, critical) the card fires; but
    # the true category has 80 SKUs (30 / 80 = 38%).
    for i in range(30):
        products.append(NormalizedProduct(
            id=f'mm{i}', name=f'Sample Makers Rosin {i}', brand='Sample Makers',
            category='concentrate', size='1g', price_cents=5000,
            thc_pct=75.0, description='live rosin',
            image_url='https://x/p.png', in_stock=True,
        ))
    # 10 other branded concentrate SKUs (so branded total = 40).
    for i in range(10):
        products.append(NormalizedProduct(
            id=f'o{i}', name=f'Other Rosin {i}', brand=f'Brand{i}',
            category='concentrate', size='1g', price_cents=5000,
            thc_pct=75.0, description='live rosin',
            image_url='https://x/p.png', in_stock=True,
        ))
    # 40 UNBRANDED concentrate SKUs (brand=None) so the true category = 80.
    for i in range(40):
        products.append(NormalizedProduct(
            id=f'u{i}', name=f'House Concentrate {i}', brand=None,
            category='concentrate', size='1g', price_cents=5000,
            thc_pct=75.0, description='live rosin',
            image_url='https://x/p.png', in_stock=True,
        ))
    menu = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )

    cards = _brand_concentration_cards(home_menu=menu)
    # 30 / 80 = 37.5% -> high band (>=35%), still fires, but the copy must
    # reflect the full-category denominator (80), not the branded-only 40.
    assert len(cards) == 1, f'expected 1 card, got {[c["title"] for c in cards]}'
    card = cards[0]
    blob = ' '.join(
        str(card.get(k, '')) for k in ('title', 'observation', 'action')
    )
    assert '80' in blob, (
        f'card must use the full-category denominator (80), got: {blob!r}'
    )
    assert '40 concentrate' not in blob, (
        f'card must not use the branded-only denominator (40), got: {blob!r}'
    )
    # 30 / 80 = 38% not 75%.
    assert '38%' in blob, f'expected the corrected 38% share, got: {blob!r}'
    assert '75%' not in blob, f'must not report the inflated 75% share: {blob!r}'


def test_brand_concentration_card_band_uses_full_denominator():
    """Issue #354 (H1): a concentration that looks 'critical' against the
    branded-only denominator but is only 'watch' (< 35%) against the full
    category must be re-evaluated against the full denominator and dropped.

    Branded-only: 12 / 20 branded = 60% (critical). Full category: 12 / 60 =
    20% (watch). The card must NOT fire - 20% is a watch-band concentration
    that lives in the extras panel, not an action card.
    """
    from api.services.scoring.improvements import _brand_concentration_cards

    products = []
    for i in range(12):
        products.append(NormalizedProduct(
            id=f'd{i}', name=f'Dominant Edible {i}', brand='Sample Gummies',
            category='edible', size='10mg', price_cents=2000,
            thc_pct=None, description='gummies',
            image_url='https://x/p.png', in_stock=True,
        ))
    for i in range(8):
        products.append(NormalizedProduct(
            id=f'o{i}', name=f'Other Edible {i}', brand=f'Brand{i}',
            category='edible', size='10mg', price_cents=2000,
            thc_pct=None, description='gummies',
            image_url='https://x/p.png', in_stock=True,
        ))
    # 40 unbranded edibles -> true category = 60; 12 / 60 = 20% (watch).
    for i in range(40):
        products.append(NormalizedProduct(
            id=f'u{i}', name=f'House Edible {i}', brand=None,
            category='edible', size='10mg', price_cents=2000,
            thc_pct=None, description='gummies',
            image_url='https://x/p.png', in_stock=True,
        ))
    menu = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )

    cards = _brand_concentration_cards(home_menu=menu)
    assert cards == [], (
        f'12/60 = 20% is a watch-band concentration against the full '
        f'category; no card should fire. Got: {[c["title"] for c in cards]}'
    )


def test_brand_attribution_gap_is_not_double_counted():
    """Issue #354 (M1): when the merchandising tag_unbranded card fires (low
    branded coverage), the metadata card must NOT also target the
    brand-attribution gap. Two cards pointing at the same unbranded SKUs
    double-count the same job in effort_hours_total and burn a card slot.
    """
    cohort = _cohort_with_majority_brands()
    # Home carries every cohort-majority brand but 44% of SKUs are unbranded,
    # so the merchandising card fires tag_unbranded. Sizes are populated, so
    # the metadata card's bigger gap (without dedup) is brand attribution -
    # the same gap.
    home = _menu_with_unbranded(
        dispensary_id='home',
        branded_skus={b: 6 for b in _DEFAULT_COHORT_MAJORITY_BRANDS},  # 30
        unbranded_count=24,  # 24 / 54 = 44% unbranded
    )
    er = score_run(home, cohort)
    cards = generate_cards(er, home, cohort)

    tag_unbranded = [
        c for c in cards
        if c.get('card_template') == 'merchandising:tag_unbranded'
    ]
    assert tag_unbranded, 'expected the merchandising tag_unbranded card to fire'

    # The metadata card must NOT also direct an "Add brand attribution to N
    # SKUs" fix - that is the same job the merchandising card now owns. (A
    # maintain card mentioning brand in passing is fine; what we forbid is a
    # second card targeting the unbranded-SKU gap.)
    metadata_gap_cards = [
        c for c in cards
        if c.get('dimension') == 'metadata_completeness'
        and 'add brand attribution' in c['title'].lower()
    ]
    assert metadata_gap_cards == [], (
        f'metadata card must not duplicate the brand-attribution gap; got: '
        f'{[c["title"] for c in cards]}'
    )

    # Exactly one card directs the "add brand attribution to N SKUs" job.
    brand_attr_cards = [
        c for c in cards
        if 'add brand attribution' in c['title'].lower()
    ]
    assert len(brand_attr_cards) == 1, (
        f'exactly one card should target the brand-attribution gap; got: '
        f'{[c["title"] for c in brand_attr_cards]}'
    )
    assert (
        brand_attr_cards[0].get('card_template') == 'merchandising:tag_unbranded'
    ), 'the surviving brand-attribution card should be the merchandising one'


def test_metadata_brand_branch_falls_back_to_size_when_suppressed():
    """Issue #354 (M1): when the metadata brand branch is suppressed but the
    menu still has a real size gap, the metadata card should surface the SIZE
    gap rather than disappearing or staying on brand."""
    from api.services.scoring.improvements import _metadata_card

    # Build a menu: 30 unbranded SKUs (brand gap) AND 20 missing-size SKUs.
    products = []
    for i in range(30):
        products.append(NormalizedProduct(
            id=f'b{i}', name=f'Product {i}', brand=None,
            category='flower', size='3.5g', price_cents=3500,
            thc_pct=22.0, description='hybrid lab tested',
            image_url='https://x/p.png', in_stock=True,
        ))
    for i in range(20):
        products.append(NormalizedProduct(
            id=f's{i}', name=f'Sized Gap {i}', brand='Examplevape',
            category='flower', size=None, price_cents=3500,
            thc_pct=22.0, description='hybrid lab tested',
            image_url='https://x/p.png', in_stock=True,
        ))
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )
    card = _metadata_card(
        home_menu=home,
        cohort_menus=[],
        home_dim_normalized={},
        cohort_dim_scores={},
        target_dim_lookup={},
        suppress_brand=True,
    )
    assert card is not None
    title = card['title'].lower()
    assert 'brand attribution' not in title, (
        f'brand branch must be suppressed; got: {card["title"]!r}'
    )
    assert 'weight' in title or 'size' in title, (
        f'expected the size gap to surface; got: {card["title"]!r}'
    )


def test_mid_band_other_card_does_not_name_non_gap_baskets():
    """Issue #354 (M2): the mid_band_other card action must not hardcode
    'Start with Flower 3.5g and Vape 1g' - for a store where those baskets
    are NOT missing_mid (e.g. fragmented / over-clustered), naming them as
    gaps-to-fill contradicts the rest of the report (which tells the operator
    to THIN Vape 1g)."""
    # Cohort carries Edible 10mg across three bands so the home's missing-mid
    # there is the only missing_mid basket. Vape 1g is NOT in play here.
    cohort_edible = (
        list(range(1000, 1601, 50))
        + list(range(2000, 2601, 50))
        + list(range(3000, 3601, 50))
    )
    cohort_menus: list[NormalizedMenu] = []
    for i in range(3):
        products = []
        for j, price in enumerate(cohort_edible):
            products.append(NormalizedProduct(
                id=f'c{i}-e-{j}', name=f'Edible {j}', brand='Sample Edibles',
                category='edible', size='10mg', price_cents=price,
                thc_pct=None, description='gummies lab tested',
                image_url='https://x/p.png', in_stock=True,
            ))
        cohort_menus.append(NormalizedMenu(
            dispensary_id=f'c{i}', source='csv',
            read_at=datetime.now(timezone.utc), products=tuple(products),
        ))
    # Home: value + top on Edible 10mg, no mid.
    home_products = []
    for j, price in enumerate([1100, 1200, 3200, 3300]):
        home_products.append(NormalizedProduct(
            id=f'home-e-{j}', name=f'Edible {j}', brand='Sample Edibles',
            category='edible', size='10mg', price_cents=price,
            thc_pct=None, description='gummies lab tested',
            image_url='https://x/p.png', in_stock=True,
        ))
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(home_products),
    )
    from api.services.scoring.improvements import _mid_band_card

    card = _mid_band_card(home_menu=home, cohort_menus=cohort_menus)
    assert card is not None, 'expected the mid_band_other card to fire'
    action = card['action']
    # The action must not name Vape 1g (not a missing_mid basket here).
    assert 'Vape 1g' not in action, (
        f'action must not hardcode Vape 1g as a gap-to-fill; got: {action!r}'
    )
    # It must not name Flower 3.5g either (also not in the affected list).
    assert 'Flower 3.5g' not in action, (
        f'action must not hardcode Flower 3.5g as a gap-to-fill; got: '
        f'{action!r}'
    )


def test_mid_band_other_card_only_names_actual_missing_mid_baskets():
    """Issue #354 (M2): the action may reference affected baskets but only
    those whose verdict is actually missing_mid. Here Edible 10mg is the
    missing-mid basket, so the action should be able to point at it (or stay
    generic), but never at a basket not in the affected set."""
    cohort_edible = (
        list(range(1000, 1601, 50))
        + list(range(2000, 2601, 50))
        + list(range(3000, 3601, 50))
    )
    cohort_menus: list[NormalizedMenu] = []
    for i in range(3):
        products = []
        for j, price in enumerate(cohort_edible):
            products.append(NormalizedProduct(
                id=f'c{i}-e-{j}', name=f'Edible {j}', brand='Sample Edibles',
                category='edible', size='10mg', price_cents=price,
                thc_pct=None, description='gummies lab tested',
                image_url='https://x/p.png', in_stock=True,
            ))
        cohort_menus.append(NormalizedMenu(
            dispensary_id=f'c{i}', source='csv',
            read_at=datetime.now(timezone.utc), products=tuple(products),
        ))
    home_products = []
    for j, price in enumerate([1100, 1200, 3200, 3300]):
        home_products.append(NormalizedProduct(
            id=f'home-e-{j}', name=f'Edible {j}', brand='Sample Edibles',
            category='edible', size='10mg', price_cents=price,
            thc_pct=None, description='gummies lab tested',
            image_url='https://x/p.png', in_stock=True,
        ))
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc), products=tuple(home_products),
    )
    from api.services.scoring.improvements import _mid_band_card

    card = _mid_band_card(home_menu=home, cohort_menus=cohort_menus)
    assert card is not None
    # The hardcoded contradiction line must be gone.
    assert 'if those are also gaps' not in card['action'], (
        f'the speculative hardcoded basket line must be removed; got: '
        f'{card["action"]!r}'
    )


def test_content_card_drops_leading_zero_no_description_clause():
    """Issue #354 (L1): when the no-description count is 0, the content card
    observation must not lead with '0 of N products have no description'. It
    should lead with the under-60-char count instead."""
    # Every product HAS a description, but all are under 60 chars.
    products = [
        NormalizedProduct(
            id=f'p{i}', name=f'Product {i}', brand='Examplevape',
            category='flower', size='3.5g', price_cents=3500,
            thc_pct=22.0, description='short desc',  # < 60 chars
            image_url='https://x/p.png', in_stock=True,
        )
        for i in range(40)
    ]
    home = NormalizedMenu(
        dispensary_id='home', source='csv',
        read_at=datetime.now(timezone.utc),
        products=tuple(products),
    )
    from api.services.scoring.improvements import _content_card

    card = _content_card(
        home_menu=home,
        cohort_menus=[],
        home_dim_normalized={},
        cohort_dim_scores={},
        target_dim_lookup={},
    )
    assert card is not None
    obs = card['observation']
    assert not obs.startswith('0 '), (
        f'observation must not lead with a zero-clause; got: {obs!r}'
    )
    assert 'have no description' not in obs.split('.')[0], (
        f'the no-description clause must be dropped when the count is 0; '
        f'got: {obs!r}'
    )
    # The under-60 count (40) must still be present.
    assert '40' in obs, f'expected the under-60-char count (40); got: {obs!r}'


def test_csv_menu_gets_no_freshness_advice():
    """A CSV has no last-updated date and no stock status, so the report must
    not tell the store to add them. This calls the card directly, because
    generate_cards keeps only the top 7 and can drop it by chance."""
    from pathlib import Path

    from api.services.menu_ingest.local_menu import load_menu_csv

    folder = Path(__file__).resolve().parents[3] / 'examples' / 'menus'
    home = load_menu_csv(folder / 'example-home.csv')
    cohort = [load_menu_csv(folder / f'example-store-0{i}.csv') for i in range(1, 6)]
    result = score_run(home, cohort)
    card = _freshness_card(
        home_menu=home,
        cohort_menus=cohort,
        home_dim_normalized=result.normalized,
        cohort_dim_scores={},
        target_dim_lookup={d.dimension: d for d in result.dimensions},
    )
    assert card is None
