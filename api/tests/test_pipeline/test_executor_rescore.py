"""Issue #277: rescore round-trip regression coverage.

When run_pipeline is re-enqueued for a previously completed run, the
SELECT used to return the post-scoring full_report_json (a compact
blob with no `products` key) and _home_menu_from_run produced an empty
NormalizedMenu — scoring then ran against zero products and produced
garbage.

The fix moves the pre-scoring home menu to its own column
(home_menu_seed) that persist_results never overwrites. These tests
pin the dual-read behavior: prefer home_menu_seed, fall back to
full_report_json for legacy runs.
"""
from __future__ import annotations

from datetime import datetime, timezone

from api.services.pipeline.executor import _home_menu_from_run


def _menu_payload(*, products: int) -> dict:
    return {
        'dispensary_id': 'home-uuid-1',
        'source': 'csv',
        'read_at': datetime.now(timezone.utc).isoformat(),
        'products': [
            {
                'id': f'p-{i}',
                'name': f'Product {i}',
                'brand': 'Acme',
                'category': 'flower',
                'size': '3.5g',
                'price_cents': 4500,
                'thc_pct': 22.5,
                'description': 'A pleasant strain.',
                'image_url': 'https://r2.example.com/img.png',
                'in_stock': True,
            }
            for i in range(products)
        ],
        'last_menu_update_at': None,
    }


def _scored_blob() -> dict:
    """Shape of full_report_json AFTER persist_results writes it.

    Critically: no `products` key. _home_menu_from_run reading from this
    blob without home_menu_seed is the original #277 bug.
    """
    return {
        'overall_score': 78.3,
        'rubric_version': 'v1',
        'dimensions': [],
        'leaderboard': [],
        'home_products': [
            {'id': 'p-0', 'name': 'Product 0', 'description_len': 18, 'has_image': True},
        ],
    }


def test_home_menu_loads_from_home_menu_seed_when_full_report_is_scored():
    """The new code path: home_menu_seed has the menu, full_report_json
    is the scored blob (no `products` key). _home_menu_from_run should
    prefer the seed and return a populated NormalizedMenu."""
    run = {
        'home_dispensary_id': 'home-uuid-1',
        'home_menu_seed': _menu_payload(products=12),
        'full_report_json': _scored_blob(),
    }

    menu = _home_menu_from_run(run)

    assert len(menu.products) == 12
    assert menu.products[0].id == 'p-0'
    assert menu.products[0].name == 'Product 0'
    assert menu.products[0].description == 'A pleasant strain.'
    assert menu.products[0].image_url == 'https://r2.example.com/img.png'


def test_home_menu_falls_back_to_full_report_when_seed_missing():
    """Legacy back-compat: pre-migration runs have no home_menu_seed but
    do have full_report_json.products (pre-scoring shape). The fallback
    keeps those scoreable."""
    run = {
        'home_dispensary_id': 'home-uuid-1',
        'home_menu_seed': None,
        'full_report_json': _menu_payload(products=5),
    }

    menu = _home_menu_from_run(run)

    assert len(menu.products) == 5


def test_home_menu_empty_when_both_sources_lack_products():
    """The truly broken case: completed legacy run whose
    full_report_json was overwritten by persist_results and which has
    no home_menu_seed. Rescoring those still returns an empty menu —
    the migration backfill only covers runs that hadn't completed yet.
    This documents the limitation."""
    run = {
        'home_dispensary_id': 'home-uuid-1',
        'home_menu_seed': None,
        'full_report_json': _scored_blob(),
    }

    menu = _home_menu_from_run(run)

    assert menu.products == ()


def test_home_menu_seed_accepts_json_string():
    """asyncpg's jsonb codec sometimes returns strings depending on
    pool configuration. _home_menu_from_run already handled this for
    full_report_json; the same path now covers home_menu_seed."""
    import json as _json

    run = {
        'home_dispensary_id': 'home-uuid-1',
        'home_menu_seed': _json.dumps(_menu_payload(products=3)),
        'full_report_json': _scored_blob(),
    }

    menu = _home_menu_from_run(run)

    assert len(menu.products) == 3
