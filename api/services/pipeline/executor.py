"""7-step pipeline orchestrator (COMP-04..07, D-27, D-28, Pitfall 5).

Entry point: ``run_pipeline(pool, run_id) -> None``. Composes every Wave 2/3
subsystem in the order:

  1. load_run       — SELECT comparison_runs row; decode home menu from
                      `full_report_json` (seeded by Plan 32-07's create_run).
  2. select_cohort  — api.services.selection.competitors.select_nearest.
  3. read_menus     — for each competitor: read_local_menu(menu_url).
                      Per-competitor failures are caught + logged via
                      comparison_run_competitors.last_error; a single failing
                      menu does NOT kill the run.
  4. quality_gate   — REMOVED 2026-04-24 (32-uat product tweak). Previously
                      D-28 auto-refunded paid runs with <10 usable menus
                      via _set_failed. Replaced with "10 closest, no distance
                      cap" cohort — every paid run now produces a report, and
                      the _set_failed helper has been deleted (refactor M-7).
  5. score          — api.services.scoring.engine.run(menu, cohort).
  6. persist        — UPDATE comparison_runs SET full_report_json (combined
                      blob with teaser + dimensions + leaderboard +
                      improvement_cards), teaser_score, completed_at,
                      status='completed'.
  7. notify         — paid tier only: send_run_completed (D-18).

Schema-reconciliation note (Rule 3 — Blocking for the plan spec):
  The plan's ``<interfaces>`` block assumed comparison_runs columns that
  do not exist in the applied 32-01 schema:
    - step, competitors_completed, total_competitors, eta_seconds,
      home_menu_json, is_paid, email, overall_score, top_competitor_name,
      dimensions_json, leaderboard_json, improvement_cards_json, teaser_json

  Actual schema exposes: status, tier, full_report_json, teaser_score,
  competitors_read, competitors_total, started_at, completed_at,
  emails_sent, rubric_version.

  This orchestrator writes to the real columns. Plan 32-07's create_run
  already stores the home NormalizedMenu JSON in full_report_json; we
  decode it, overwrite with the report blob at persist time, and surface
  the teaser under a "teaser" key (consistent with how get_run reads
  full_report.get('teaser')).

The home menu is ALWAYS loaded from full_report_json at pipeline entry. Only
competitor menus are read here.
"""
from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from datetime import date, datetime, timezone

from asyncpg import Pool

from api.services.email.send import send_run_completed  # send_run_refunded retired 32-uat
from api.services.market_tier import descriptor_for_state, tier_for_state
from api.services.menu_ingest.image_probe import ProbeResult, probe_menu
from api.services.menu_ingest.local_menu import read_local_menu
from api.services.scoring.engine import run as score_engine_run
from api.services.scoring.improvements import generate_cards
from api.services.scoring.rubric_version import load_weights
from api.services.scoring.types import NormalizedMenu, NormalizedProduct
from api.services.selection.competitors import CompetitorRow, select_nearest
from api.telemetry import emit_event_server
# trigger_refund retired 32-uat (auto-refund path removed with quality gate).


logger = logging.getLogger(__name__)

# 32-uat product tweak 2026-04-24: dropped D-28 auto-refund.
# MIN_COHORT_FOR_PAID removed — paid runs always produce a report, even when
# every competitor menu fails. The leaderboard will show "—" for missing
# menus, but users get something for their money.

# Issue #46: when a competitor menu has fewer than this many products
# we treat the row as non-viable and pull in the next-nearest dispensary.
# This stops near-empty menus from polluting
# the cohort that goes to scoring.
MIN_VIABLE_PRODUCTS = 50

# Cap on how far we walk past the original 10 nearest looking for viable
# replacements. If we exhaust this many and still have <10 viable rows, we
# ship with what we have rather than fail the run (no auto-refund — see note
# above). 25 gives us 15 replacements over the original 10 target.
MAX_CANDIDATES = 25
TARGET_COHORT_SIZE = 10

# Issue #285: when the home menu has fewer than this many SKUs the rest
# of the report (action plan, projection math, positioning chassis, rank
# string) is operationally meaningless: an empty menu would still get a
# score, a full action plan, and an impossible rank. Short-circuit before
# scoring and write a special-cased report blob that the FE renders as "menu
# not detected".
MIN_SKUS_FOR_REPORT = 25

# PR 2.5 (#214): a per-dimension "top performer" callout requires the
# competitor to have a real menu sample, not 100 vape carts that happen
# to undercut on price. Below this threshold the dimension score is too
# easily a sample-size artifact (see pricing_competitiveness fallback
# logic) for "top performer" framing to be honest. Picked at 200 SKUs
# because that's roughly where a single-category boutique becomes a
# multi-category operator and the score reflects the same surface area
# the home store is being measured on.
_MIN_TOP_PERFORMER_SKUS = 200


async def run_pipeline(pool: Pool, run_id: str) -> None:
    '''Run the end-to-end comparison pipeline for a single run_id.

    Exceptions propagate so Procrastinate's retry=2 can kick in. Callers
    (api.services.queue.tasks.run_comparison) pass the run_id from the
    deferred job payload.
    '''
    # Step 1 — load run + home menu from full_report_json seed.
    # PR 4.1 (#156, #209): also pull the home dispensary's state code so
    # the persisted report can carry a market-maturity tier callout per
    # api/services/market_tier.py without a second round trip.
    async with pool.acquire() as conn:
        run = await conn.fetchrow(
            '''
            SELECT r.id, r.user_id, r.home_dispensary_id, r.tier, r.status,
                   r.full_report_json, r.home_menu_seed, r.emails_sent,
                   d.state AS home_state,
                   d.name AS home_store_name
            FROM comparison_runs r
            LEFT JOIN dispensaries d ON d.id = r.home_dispensary_id
            WHERE r.id = $1
            ''',
            run_id,
        )
    if run is None:
        logger.error('pipeline_run_not_found', extra={'run_id': run_id})
        return

    is_paid = _col(run, 'tier') == 'paid'
    home_menu = _home_menu_from_run(run)

    await _mark_started(pool, run_id)

    # Issue #285: short-circuit when the home menu has too few SKUs to score
    # meaningfully. The scoring + improvements + chassis layers all assume
    # a real sample to compare against the cohort; a 0-SKU home produces a
    # full report with a score, an impossible rank,
    # and a chassis classification of "Lifestyle / Brand-Forward" — all
    # noise. Land a small report blob the FE renders as a clear "menu not
    # detected" state instead of the misleading scored UI.
    if len(home_menu.products) < MIN_SKUS_FOR_REPORT:
        logger.warning(
            'pipeline_empty_home_menu',
            extra={
                'run_id': run_id,
                'home_product_count': len(home_menu.products),
                'home_dispensary_id': _col(run, 'home_dispensary_id'),
            },
        )
        await _persist_empty_menu_report(
            pool, run_id, home_menu, _col(run, 'home_dispensary_id'),
        )
        await _mark_completed(pool, run_id)
        return

    # Step 2 — select competitors.
    # Issue #46: pull MAX_CANDIDATES (25) so the executor has runway to
    # replace thin/error rows until TARGET_COHORT_SIZE (10) viable menus
    # have been collected. The leaderboard the user sees is built from
    # `viable_competitors` further down — they're still in distance order.
    await _set_status(pool, run_id, 'reading')
    candidates = await select_nearest(
        pool, _col(run, 'home_dispensary_id'), limit=MAX_CANDIDATES,
    )
    # Defensive cap: select_nearest honors the limit, but if a test or
    # future caller hands us a longer list we still stop at MAX_CANDIDATES.
    candidates = list(candidates)[:MAX_CANDIDATES]
    # `competitors_total` reflects the cohort the user is being shown
    # (capped at TARGET_COHORT_SIZE), not the candidate pool.
    await _set_total_competitors(pool, run_id, TARGET_COHORT_SIZE)

    # Step 3 — read menus until we have TARGET_COHORT_SIZE viable
    # menus or the candidate list runs out.
    # Phase 35 (33-17 cleanup): wrap each pipeline stage in perf_counter
    # to land real wall-clock per-stage durations on comparison_runs.
    # The /admin/reports/[id] page COALESCEs these onto the timestamp
    # arithmetic so older runs still render approximate values.
    read_started = time.perf_counter()
    cohort_menus: list[NormalizedMenu] = []
    viable_competitors: list[CompetitorRow] = []
    for rank, comp in enumerate(candidates, start=1):
        if len(viable_competitors) >= TARGET_COHORT_SIZE:
            break
        # Rank is the candidate index. The user-facing leaderboard uses the
        # viable_competitors list, which is in the same distance order.
        menu, status, err = await _read_competitor_menu(run_id, comp)
        product_count = len(menu.products) if menu else 0
        if menu and status == 'ok':
            cohort_menus.append(menu)
            viable_competitors.append(comp)
        await _upsert_competitor_row(
            pool, run_id, comp, rank, status, err, product_count=product_count,
        )
        await _set_progress(pool, run_id, len(viable_competitors))
    read_ms = int((time.perf_counter() - read_started) * 1000)
    await _set_stage_ms(pool, run_id, 'read_ms', read_ms)

    successful = len(cohort_menus)
    logger.info(
        'cohort_menu_summary',
        extra={
            'run_id': run_id,
            'successful': successful,
            'candidates_offered': len(candidates),
            'target': TARGET_COHORT_SIZE,
        },
    )

    # Step 4 — quality gate REMOVED (32-uat product tweak 2026-04-24).
    # Previously: paid runs with <10 usable menus triggered auto-refund
    # via stripe_refund.trigger_refund + send_run_refunded. This was replaced
    # with a "10 closest, no distance cap" cohort — removing the refund path
    # means users always get a report (even with mostly-empty cohorts on
    # long-tail rural markets). The scoring engine handles empty cohorts
    # gracefully by falling back to absolute-score rendering instead of
    # cohort-relative z-scores.

    # Issue #133: HEAD-probe every unique image URL across home + cohort
    # before scoring so polish_hygiene can flag broken assets alongside
    # missing / placeholder images. Uses image_probe_cache (24h TTL) to
    # skip URLs we've already validated. Failures inside probe_menu are
    # caught here so a flaky network on the worker doesn't punish
    # operators — we fall back to ``image_probe=None`` and polish_hygiene
    # behaves identically to pre-#133.
    image_probe: dict[str, ProbeResult] | None = {}
    try:
        for m in (home_menu, *cohort_menus):
            image_probe.update(await probe_menu(m, pool))
    except Exception as exc:  # pragma: no cover - defensive
        logger.warning(
            'image_probe_pass_failed run_id=%s err=%s', run_id, str(exc)[:300],
        )
        image_probe = None

    # Step 5 — score. The scoring engine is pure-python, no I/O.
    await _set_status(pool, run_id, 'scoring')
    score_started = time.perf_counter()
    # Issue #288: pass market_tier into the engine so
    # pricing_competitiveness can apply the saturated-market floor-leak
    # penalty (matching the CA / OR / CO cohort median is matching a
    # race-to-the-bottom). All cohort members score under the same
    # tier inside engine.run so normalization stays apples-to-apples.
    pricing_tier = tier_for_state(_col(run, 'home_state'))
    engine_result = score_engine_run(
        home_menu, cohort_menus,
        image_probe=image_probe,
        market_tier=pricing_tier,
    )
    score_ms = int((time.perf_counter() - score_started) * 1000)
    await _set_stage_ms(pool, run_id, 'score_ms', score_ms)

    # Step 6 — persist the combined report blob.
    # Issue #46: the leaderboard reflects the viable cohort (the 10 rows
    # the user actually sees), not every candidate we tried.
    # PR 4.1 (#156): pass the home dispensary's state through so the
    # persisted blob can carry a market-maturity tier context block
    # without re-fetching the dispensary row.
    render_started = time.perf_counter()
    await _persist_results(
        pool, run_id, engine_result, viable_competitors,
        cohort_menus=cohort_menus, home_menu=home_menu,
        home_state=_col(run, 'home_state'),
        home_store_name=_col(run, 'home_store_name'),
    )
    render_ms = int((time.perf_counter() - render_started) * 1000)
    await _set_stage_ms(pool, run_id, 'render_ms', render_ms)

    # Step 7 — notify (paid only per D-18).
    await _mark_completed(pool, run_id)
    if is_paid:
        await send_run_completed(pool, run_id)
        # Eager PDF render: enqueue but don't await. The Download Report
        # button reads pdf_url off the run row and resolves to a real
        # <a download> when populated; falls back to the synchronous
        # /pdf endpoint until then so old runs + cache misses still work.
        try:
            from api.services.queue.app import procrastinate_app
            await procrastinate_app.configure_task(
                name='generate_report_pdf', queue='comparisons',
            ).defer_async(run_id=str(run_id))
        except Exception as exc:  # noqa: BLE001
            # Don't fail the run on enqueue failure; the synchronous
            # endpoint still works, the user just pays the 5-15s wait.
            logger.warning(
                'eager_pdf: enqueue failed run_id=%s err=%s',
                run_id, exc,
            )

    # Phase 33-10: emit run_completed using the session_id stashed at create
    # time. Best-effort; emit_event_server logs + skips when session_id is
    # absent (older runs predating this plan).
    await emit_event_server(
        pool,
        'run_completed',
        session_id=_session_id_from_emails(_col(run, 'emails_sent')),
        surface='compare',
        user_id=str(_col(run, 'user_id')) if _col(run, 'user_id') else None,
        properties={
            'run_id': str(run_id),
            'tier': _col(run, 'tier'),
            'competitor_count': len(viable_competitors),
        },
    )


# ---------------------------------------------------------------------------
# Step helpers
# ---------------------------------------------------------------------------


async def _read_competitor_menu(
    run_id: str, comp: CompetitorRow,
) -> tuple[NormalizedMenu | None, str, str | None]:
    '''Return (menu, menu_status, error) for one competitor.

    A store without a menu gets 'no_menu'. A file that cannot be read
    gets 'error' with the reason; it does not stop the run. A menu with fewer
    than MIN_VIABLE_PRODUCTS rows gets 'thin_menu', and the next store in
    distance order takes its place.
    '''
    if not comp.menu_url:
        return None, 'no_menu', None
    try:
        menu = await asyncio.to_thread(read_local_menu, comp.menu_url)
    except Exception as e:  # noqa: BLE001 - one bad file must not stop the run
        logger.warning(
            'competitor_menu_failed',
            extra={'run_id': run_id, 'dispensary_id': comp.id, 'err': str(e)[:500]},
        )
        return None, 'error', str(e)[:500]
    if len(menu.products) < MIN_VIABLE_PRODUCTS:
        return menu, 'thin_menu', None
    return menu, 'ok', None


# ---------------------------------------------------------------------------
# SQL write helpers. Each one acquires and releases its own connection.
# ---------------------------------------------------------------------------


async def _mark_started(pool: Pool, run_id: str) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            'UPDATE comparison_runs SET started_at = now() WHERE id = $1 AND started_at IS NULL',
            run_id,
        )


async def _set_status(pool: Pool, run_id: str, status: str) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            'UPDATE comparison_runs SET status = $1 WHERE id = $2',
            status, run_id,
        )


_STAGE_MS_COLUMNS = frozenset({'read_ms', 'score_ms', 'render_ms'})


async def _set_stage_ms(pool: Pool, run_id: str, column: str, ms: int) -> None:
    '''Phase 35 (33-17 cleanup) — write a wall-clock per-stage duration.

    `column` is one of read_ms / score_ms / render_ms. The frozenset
    guard exists because `column` is interpolated into the SQL string;
    asyncpg doesn't support parameterised identifiers. Any drift between
    callers and schema raises ValueError so the failure path is identical
    under `python -O` (which strips asserts).
    '''
    if column not in _STAGE_MS_COLUMNS:
        raise ValueError(f'unknown stage column: {column}')
    async with pool.acquire() as conn:
        await conn.execute(
            f'UPDATE comparison_runs SET {column} = $1 WHERE id = $2',
            ms, run_id,
        )


async def _set_total_competitors(pool: Pool, run_id: str, total: int) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            'UPDATE comparison_runs SET competitors_total = $1 WHERE id = $2',
            total, run_id,
        )


async def _set_progress(pool: Pool, run_id: str, done: int) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            'UPDATE comparison_runs SET competitors_read = $1 WHERE id = $2',
            done, run_id,
        )


async def _mark_completed(pool: Pool, run_id: str) -> None:
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET status = 'completed', completed_at = now()
            WHERE id = $1
            ''',
            run_id,
        )


async def _upsert_competitor_row(
    pool: Pool,
    run_id: str,
    comp: CompetitorRow,
    rank: int,
    status: str,
    err: str | None,
    product_count: int = 0,
) -> None:
    '''Idempotent upsert — a retried pipeline writes the same rows again.

    Issue #50: persists product_count so admin debugging + leaderboard
    rendering have a reliable count without re-deserializing the menu blob.
    '''
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            INSERT INTO comparison_run_competitors
              (run_id, dispensary_id, distance_miles, rank_in_run,
               menu_status, last_error, menu_read_at, product_count)
            VALUES ($1, $2, $3, $4, $5, $6, now(), $7)
            ON CONFLICT (run_id, dispensary_id)
              WHERE dispensary_id IS NOT NULL DO UPDATE
              SET menu_status = EXCLUDED.menu_status,
                  last_error = EXCLUDED.last_error,
                  menu_read_at = EXCLUDED.menu_read_at,
                  rank_in_run = EXCLUDED.rank_in_run,
                  product_count = EXCLUDED.product_count
            ''',
            run_id, comp.id, comp.miles, rank, status, err, product_count,
        )


async def _persist_empty_menu_report(
    pool: Pool,
    run_id: str,
    home_menu: NormalizedMenu,
    home_dispensary_id: str | None,
) -> None:
    """Issue #285: write a sentinel report blob for an empty home menu.

    Shape stays compatible with the existing FE payload contract — every
    optional section the FE checks for (`leaderboard`, `dimensions`,
    `improvements`, `extras`, `home_summary`, `cohort_summary`) is present
    and explicitly empty. The `menu_status` field is the operator
    signal: when set to `empty_menu`, the FE renders the "menu not
    detected" panel and skips the scored UI entirely.

    error_code = 'empty_home_menu' so admins (and the future CSV export
    in /admin/reports) can filter for the failure mode without parsing
    the JSON blob.
    """
    payload = {
        'menu_status': 'empty_menu',
        'home_product_count': len(home_menu.products),
        'home_summary': {'product_count': len(home_menu.products)},
        'cohort_summary': {'cohort_size': 0},
        'dimensions': [],
        'leaderboard': [],
        'improvements': [],
        'home_products': [],
        'extras': {},
        'rubric_version': 'empty_menu',
    }
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET full_report_json = $1::jsonb,
                error_code = 'empty_home_menu',
                error_message = $2,
                teaser_score = 0
            WHERE id = $3
            ''',
            json.dumps(payload),
            (
                f'The home menu has {len(home_menu.products)} SKUs - '
                f'below the {MIN_SKUS_FOR_REPORT}-SKU threshold needed for a '
                f'meaningful scored report.'
            ),
            run_id,
        )


async def _persist_results(
    pool: Pool,
    run_id: str,
    engine_result,
    competitors: list[CompetitorRow],
    cohort_menus: list[NormalizedMenu] | None = None,
    home_menu: NormalizedMenu | None = None,
    home_state: str | None = None,
    home_store_name: str | None = None,
) -> None:
    '''Write the combined report blob to comparison_runs.full_report_json.

    Schema-reality: there is no separate dimensions_json / leaderboard_json /
    improvement_cards_json / teaser_json column. Plan 32-07's report endpoint
    reads `full_report_json.get('dimensions' | 'leaderboard' | ...)`. We
    match that contract here.

    Issue #50: leaderboard rows now carry overall_score + product_count so
    the UI shows real comparisons instead of distance-only rows.
    '''
    # The report shows a dimension's share only when all shares are equal.
    # Custom weights are private, so the report shows no share for them (0).
    weights = load_weights()
    per_dim_weight = (
        1.0 / len(weights) if len(set(weights.values())) == 1 else 0.0
    )
    # Iter 39: compute cohort median + top performer per dimension so the UI
    # can answer "who is best at metadata?" without re-deriving from leaderboard.
    # Each entry is (score, name, product_count) so we can filter sparse-menu
    # competitors out of "top performer" eligibility (PR 2.5, #214).
    cohort_dim_lookup: dict[str, list[tuple[float, str, int]]] = {}
    for cs in engine_result.competitor_scores or ():
        # Find the competitor name via dispensary_id (slug). Build name lookup
        # from the parallel cohort_menus + competitors lists.
        name = None
        if cohort_menus and competitors:
            for comp_row, menu_row in zip(competitors, cohort_menus):
                if menu_row.dispensary_id == cs.dispensary_id:
                    name = comp_row.name
                    break
        if not name:
            continue
        for dim, score in cs.dimensions_normalized.items():
            cohort_dim_lookup.setdefault(dim, []).append(
                (score, name, cs.product_count or 0),
            )
    dimensions_payload = []
    for d in engine_result.dimensions:
        cohort_for_dim = cohort_dim_lookup.get(d.dimension, [])
        cohort_scores = sorted(s for s, _, _ in cohort_for_dim)
        cohort_median = (
            cohort_scores[len(cohort_scores) // 2] if cohort_scores else None
        )
        top = _pick_top_performer(cohort_for_dim)
        # Issue #340: surface the per-dimension raw-score distribution
        # so reviewers can see why a given raw maps to its normalized
        # value (z-score normalization with a [-2, +2] clip means raw >
        # cohort_top doesn't necessarily map to 100 on a wide spread).
        cs = engine_result.cohort_stats.get(d.dimension)
        cohort_stats_payload = None
        if cs is not None:
            cohort_stats_payload = {
                'sample_size': cs.sample_size,
                'mean': round(cs.mean, 2),
                'stdev': round(cs.stdev, 2),
                'minimum': round(cs.minimum, 2),
                'maximum': round(cs.maximum, 2),
                'median': round(cs.median, 2),
                # Round to 2dp for the FE - raw distributions can be
                # noisy on dimensions like pricing where each menu's
                # raw_score is a derived statistic.
                'raws': tuple(round(r, 2) for r in cs.raws),
            }
        evidence_payload = _json_safe_evidence(d.evidence)
        # H2 (#355): when the in-stock signal is unavailable (every menu in
        # scope reports a flat 1.0 ratio - a default value, not a real
        # measurement) the dimension does NOT use instock in its raw score.
        # Persisting instock_ratio=1.0 / instock_score=100.0 alongside the
        # "signal unavailable" flag makes the paid view render three numbers
        # that contradict each other. Strip the two derived figures so the
        # FE shows only the recency signal it actually scored on.
        if evidence_payload.get('instock_signal_unavailable'):
            evidence_payload = {
                k: v for k, v in evidence_payload.items()
                if k not in ('instock_ratio', 'instock_score')
            }
        # L2 (#355): suppress a degenerate "best at this" callout. When the
        # top performer's score equals the cohort median (a heavily-tied
        # cohort) "who is best" collapses to "best = average", which reads
        # as a contradiction. Hide the top performer in that case so the FE
        # omits the stat rather than rendering best == median.
        top_performer_payload = (
            {'name': top[1], 'score': float(top[0])} if top else None
        )
        if (
            top_performer_payload is not None
            and cohort_median is not None
            and float(top[0]) == float(cohort_median)
        ):
            top_performer_payload = None
        dimensions_payload.append({
            'dimension': d.dimension,
            'raw_score': float(d.raw_score),
            'normalized_score': float(engine_result.normalized.get(d.dimension, 0.0)),
            'weight': per_dim_weight,
            'evidence': evidence_payload,
            'cohort_median': float(cohort_median) if cohort_median is not None else None,
            'top_performer': top_performer_payload,
            'cohort_stats': cohort_stats_payload,
        })
    # Index per-competitor scores by the menu's dispensary_id (slug from
    # the menu file name, e.g. 'example-store'). The
    # `competitors` list carries the dispensary's row UUID at .id, which is
    # NOT the same as the slug, so we map UUID -> slug via the parallel
    # `cohort_menus` list (assembled in lockstep with `viable_competitors`
    # in the menu loop above).
    comp_score_by_slug = {
        cs.dispensary_id: cs for cs in (engine_result.competitor_scores or ())
    }
    # Build UUID -> slug + UUID -> menu lookups from the parallel lists.
    # When a viable_competitor has no menu (shouldn't happen — only
    # viable rows make it here), fall back to an absent score.
    uuid_to_menu: dict[str, NormalizedMenu] = {}
    if cohort_menus and competitors:
        for comp_row, menu_row in zip(competitors, cohort_menus):
            uuid_to_menu[comp_row.id] = menu_row
    # Iteration 16: pre-compute home-side keys for SKU gap analysis. Each
    # leaderboard row carries `unique_sku_count` and `unique_brand_count`
    # vs the home menu so the UI can surface "Comp X has 47 SKUs you don't".
    home_sku_keys = _sku_keys(home_menu) if home_menu else set()
    home_brand_keys = _brand_keys(home_menu) if home_menu else set()
    leaderboard = []
    for c in competitors:
        m = uuid_to_menu.get(c.id)
        cs = comp_score_by_slug.get(m.dispensary_id) if m else None
        # PR 5.11 (#283): skip competitors the engine could not score. The
        # operator was seeing leaderboard rows with score="-" and SKUs="-"
        # (e.g. a competitor in the cohort that the engine never
        # produced a CompetitorScore for, surfacing as a phantom
        # rank-3 row). The cohort denominator on the cover and the
        # "competitors scored" header in the box plot also diverged.
        # Drop unscored rows here so every surface agrees on the count.
        if cs is None:
            logger.info(
                'leaderboard_skip_unscored',
                extra={
                    'run_id': run_id,
                    'dispensary_id': c.id,
                    'name': c.name,
                    'slug': m.dispensary_id if m else None,
                },
            )
            continue
        # Issue #302: drop zero-product rows. A second
        # entry for the same store without products would show a phantom
        # competitor.
        if not cs.product_count:
            logger.info(
                'leaderboard_skip_zero_product',
                extra={
                    'run_id': run_id,
                    'dispensary_id': c.id,
                    'name': c.name,
                },
            )
            continue
        # Issue #315: classify the competitor as independent / small-
        # chain / regional-MSO / national-MSO so the FE can render the
        # affiliation badge next to the name. Chain math is structurally
        # different from independent math; flattening them in the cohort
        # masks the real strategic comparison set.
        from api.services.scoring.chain_affiliation import (
            chain_affiliation_label,
            classify_chain_affiliation,
        )

        chain_affiliation = classify_chain_affiliation(
            parent_brand_id=c.parent_brand_id,
            chain_size=c.chain_size,
        )
        row = {
            'id': c.id,
            'name': c.name,
            'miles': float(c.miles),
            'overall_score': float(cs.overall_score),
            'product_count': cs.product_count,
            'dimensions': cs.dimensions_normalized,
            'chain_affiliation': chain_affiliation,
            'chain_affiliation_label': chain_affiliation_label(
                chain_affiliation,
            ),
            'chain_size': c.chain_size,
            # Issue #327: editorial neighborhood-shape classification.
            # Absent on rows that haven't been classified yet so the FE
            # hides the second badge instead of rendering a default.
            'trade_area_type': c.trade_area_type,
        }
        if m:
            row['category_breakdown'] = _category_breakdown(m)
            row['top_brands'] = _top_brands(m, n=5)
            comp_sku_keys = _sku_keys(m)
            comp_brand_keys = _brand_keys(m)
            row['unique_sku_count'] = len(comp_sku_keys - home_sku_keys)
            row['unique_brand_count'] = len(comp_brand_keys - home_brand_keys)
        leaderboard.append(row)
    # Issue #302: dedupe by normalized chain name + geographic cluster.
    # Two rows with the same banner within ~3 miles are nearly always
    # the same store appearing twice (e.g. two listings
    # matched independently). Keep the row with the
    # higher overall_score; the dropped row is logged so admin can
    # investigate if a real twin location is being eaten by the gate.
    leaderboard = _dedupe_leaderboard_chains(leaderboard, run_id=run_id)
    # PR 5.12 (#284): annotate each leaderboard row with the canonical
    # score-based rank so the printed "#N" column on the leaderboard
    # page matches the cover/exec-summary rank scheme. Without this
    # the FE table fell back to positional index (distance order) and
    # contradicted the score-based rank on the cover.
    score_ordered = sorted(
        leaderboard,
        key=lambda r: r.get('overall_score') or 0,
        reverse=True,
    )
    score_rank_by_id = {
        r['id']: i + 1 for i, r in enumerate(score_ordered)
    }
    for r in leaderboard:
        r['rank'] = score_rank_by_id.get(r['id'])
    top_3_names = [r['name'] for r in score_ordered[:3]]
    teaser = {
        'overall_score': float(engine_result.overall_score),
        'top_3_competitor_names': top_3_names,
        'locked_dim_count': len(engine_result.dimensions),
    }
    # Home dispensary breakdown for the report header / category tab.
    home_summary = _home_summary(home_menu) if home_menu else {}
    cohort_summary = _cohort_summary(cohort_menus or [])
    cohort_summary['freshness'] = _cohort_freshness(cohort_menus or [])
    # PR 5.11 (#283): if the engine dropped a menu (e.g. one
    # with a normalization quirk), the leaderboard contains fewer
    # rows than cohort_menus. Re-pin cohort_size to the leaderboard
    # length so every surface (cover, rank, box plot) agrees on the
    # denominator. _cohort_summary's other stats (medians, brand counts,
    # freshness) stay computed across the broader cohort_menus pool -
    # the denominator is the only field affected by engine-drop.
    cohort_summary['cohort_size'] = len(leaderboard)
    # Issue #333: the freshness block independently reported its own
    # cohort_size derived from cohort_menus (4 vs leaderboard's 3 on
    # one run). Re-pin freshness.cohort_size to leaderboard
    # length too so every nested denominator agrees with the top-level
    # value. Other freshness fields (oldest/newest read_at) stay
    # accurate against the broader cohort_menus pool.
    if isinstance(cohort_summary.get('freshness'), dict):
        cohort_summary['freshness']['cohort_size'] = len(leaderboard)
    # Iteration 17: price index per category against the cohort.
    if home_menu and (cohort_menus or []):
        home_summary['price_index'] = _price_index_by_category(
            home_menu, cohort_menus or [],
        )
    # PR 4.1 (#156): market-maturity tier from the home dispensary's state.
    # Drives both the report-cover callout and tier-aware caveats on the
    # pricing recommendation cards (the median-chase advice that lands in
    # a saturated market is different from the trajectory advice that
    # lands in an emerging one).
    market_tier = tier_for_state(home_state)
    market_descriptor = descriptor_for_state(home_state)
    market_context = {
        'state': (home_state.upper() if home_state else None),
        'tier': market_tier,
        'tier_label': market_descriptor.label,
        'summary': market_descriptor.summary,
        'pricing_note': market_descriptor.pricing_note,
    }
    # Issue #51: improvement cards from cohort gaps.
    # PR 5.1d (#219): classify the home store's positioning chassis BEFORE
    # generating cards so chassis-aware generators (currently the pricing
    # card) can reframe their copy. Falls back to None on legacy paths
    # (no competitor menus, missing home menu) so chassis-agnostic copy fires.
    cards: list[dict] = []
    positioning_chassis: dict | None = None
    if home_menu and (cohort_menus or []):
        from api.services.scoring.positioning import (
            classify_positioning_chassis,
        )

        positioning_chassis = classify_positioning_chassis(
            home_menu,
            cohort_menus or [],
            float(engine_result.overall_score),
            home_dim_normalized=dict(engine_result.normalized),
            home_store_name=home_store_name,
        )
        cards = generate_cards(
            engine_result,
            home_menu,
            cohort_menus or [],
            market_tier=market_tier,
            positioning_chassis=positioning_chassis,
            home_state=home_state,
        )
    # Issue #338: decorate the catalog_breadth dimension result with a
    # chassis caveat when the home operates a brand_house chassis. The
    # deliberate narrow assortment is the banner strategy; scoring it
    # against a full-line cohort makes the dimension read as a fix
    # target when it's really a banner-defined choice.
    _annotate_chassis_caveats(dimensions_payload, positioning_chassis)
    # PR 5.1d (#234): bench-absorption note. Sums the per-card effort
    # estimate and emits a single-string callout when the total crosses
    # one quarter of focused work for a single-store GM/owner. The
    # frontend renders this directly; computing server-side keeps the
    # threshold logic in one place.
    from api.services.scoring.improvements import (
        _bench_absorption_note,
        _estimate_total_effort_hours,
    )

    # Issue #333: pass cohort_size so the bench note prepends the thin-
    # cohort caveat when n < 5 (every cohort-relative figure becomes
    # directional, not prescriptive).
    # Issue #339: pass home_sku_count so the workload framing branches
    # by SKU tier (>1000 = team-split copy, <300 = monthly sequencing,
    # otherwise the existing GM/owner copy).
    home_sku_count = (
        len(home_menu.products) if home_menu and home_menu.products else None
    )
    bench_absorption_note = (
        _bench_absorption_note(
            cards,
            cohort_size=len(leaderboard),
            home_sku_count=home_sku_count,
        )
        if cards else None
    )
    # PR 5.11 (#282): effort_hours_total only sums action-tier work, matching
    # the bench-absorption note's framing. Hygiene cards are background
    # maintenance; they should not inflate the workload-reality readout.
    action_cards_only = [
        c for c in (cards or [])
        if isinstance(c, dict) and c.get('tier') == 'action'
    ]
    effort_hours_total = _estimate_total_effort_hours(action_cards_only)
    # PR 5.5 (#254): cannabis-industry buying-calendar context. Computed
    # after `cards` exists so the caveat can reference real card timings.
    # The function never re-orders or filters cards - it only surfaces
    # the operator's calendar position above the top-3 list.
    from api.services.scoring.calendar import calendar_context as _calendar_context

    # Issue #331: pass market_tier so calendar_context can swap the
    # post-4/20 markdown copy for the demand-build framing on emerging
    # markets (NJ/NY) where there's no inventory bulge to mark down.
    report_calendar_context = _calendar_context(
        date.today(),
        cards,
        market_tier=(market_context or {}).get('tier'),
    )
    # Issue #307: federal-trigger context. Editorial table of upcoming
    # DOJ / DEA / Farm Bill / SAFER events. Surfaces the next 2-3 events
    # on Summary so Ops Leaders plan against triggers, not the calendar.
    # Independent of cards - only depends on today's date.
    from api.services.scoring.federal_calendar import federal_trigger_context

    # Issue #332: pass home_state so the trigger context can attach a
    # per-state impact tag to each event (Farm Bill hemp reset matters
    # far more in CA / CO / OR than in NY / NJ) and a state-local rule
    # context line when one is on file.
    federal_context = federal_trigger_context(
        date.today(),
        home_state=home_state,
    )
    # Iter 36: headline insights derived from home_summary + cohort_summary.
    # These bubble the most striking patterns to the top of the report so
    # the operator gets the story without reading every panel.
    insights = _headline_insights(
        home_summary=home_summary,
        cohort_summary=cohort_summary,
        engine_result=engine_result,
        leaderboard=leaderboard,
    )
    # Issue #132: G/B/B assortment coverage. Skip on empty cohort —
    # tiers need cohort SKUs to anchor against.
    assortment = []
    if home_menu and (cohort_menus or []):
        from api.services.scoring.assortment import assortment_coverage
        assortment = assortment_coverage(home_menu, cohort_menus or [])

    # Iter 64: extras panels — THC-pricing curve, price-ladder gaps,
    # concentrate format coverage, inflated-THC QA flags. These are
    # additive insights derived from data we already have; they don't
    # contribute to the overall score and don't bump the rubric_version.
    extras: dict = {}
    if home_menu:
        from api.services.scoring.extras import build_extras
        extras = build_extras(home_menu, cohort_menus or [], home_state=home_state)

    report_blob = {
        'overall_score': float(engine_result.overall_score),
        'rubric_version': engine_result.rubric_version,
        'dimensions': dimensions_payload,
        'leaderboard': leaderboard,
        'improvement_cards': cards,
        'headline_insights': insights,
        'teaser': teaser,
        'home_summary': home_summary,
        'cohort_summary': cohort_summary,
        'assortment_coverage': assortment,
        'extras': extras,
        # PR 4.1 (#156, #209): market-maturity context for the cover callout.
        'market_context': market_context,
        # PR 5.1d (#219): home store's positioning chassis classification.
        # When None (no cohort or empty home menu) the FE renders nothing.
        'positioning_chassis': positioning_chassis,
        # PR 5.1d (#234): bench-absorption note + total effort hours
        # for the action plan summary. None when no cards or below the
        # 60-hour floor.
        'bench_absorption_note': bench_absorption_note,
        'effort_hours_total': effort_hours_total,
        # PR 5.5 (#254): calendar context callout for the action plan.
        'calendar_context': report_calendar_context,
        # Issue #307: federal-trigger context. None when the editorial
        # calendar is exhausted; FE hides the block in that case rather
        # than rendering a stale list.
        'federal_trigger_context': federal_context,
        # Issue #306: 5-field State Context block for the Summary tab
        # (regulator, label pattern, track-and-trace, tax stack, last
        # major rule change). None when the home_state is missing or
        # not yet in STATE_CONTEXT - the FE hides the panel rather
        # than rendering a half-filled placeholder.
        'state_context': _state_context_payload(home_state),
        # Issue #130: keep the home product list in the persisted report
        # so the per-improvement CSV export can identify the affected SKUs
        # without a second data source. Stored under a separate key so
        # the existing UI payload contract is unchanged.
        'home_products': _home_products_for_export(home_menu) if home_menu else [],
    }
    async with pool.acquire() as conn:
        await conn.execute(
            '''
            UPDATE comparison_runs
            SET full_report_json = $1::jsonb,
                teaser_score = $2,
                rubric_version = $3
            WHERE id = $4
            ''',
            json.dumps(report_blob),
            float(engine_result.overall_score),
            engine_result.rubric_version,
            run_id,
        )


# ---------------------------------------------------------------------------
# Home-menu deserialization
# ---------------------------------------------------------------------------


def _pick_top_performer(
    cohort_for_dim: list[tuple[float, str, int]],
) -> tuple[float, str, int] | None:
    """PR 2.5 (#214): pick the dimension top performer with a min-SKU
    eligibility filter. A 100-SKU vape-only store can rank at 100 on
    pricing competitiveness because the handful of overlapping SKUs all
    undercut the cohort - that's a sample-size artifact, not an
    "operationally beat-them-at-it" benchmark. Below
    ``_MIN_TOP_PERFORMER_SKUS`` the dimension score is too easily wrong
    for "top performer" framing to be honest.

    If the threshold filter wipes out every competitor (very small
    markets), we fall back to the full set rather than drop the stat
    entirely. Returns the (score, name, product_count) tuple or None.
    """
    if not cohort_for_dim:
        return None
    eligible = [row for row in cohort_for_dim if row[2] >= _MIN_TOP_PERFORMER_SKUS]
    pool = eligible if eligible else cohort_for_dim
    return max(pool, key=lambda kv: kv[0])


def _home_menu_from_run(run) -> NormalizedMenu:
    # Issue #277: prefer home_menu_seed (written at run-create time and
    # never overwritten). Fall back to full_report_json for legacy runs
    # whose pre-scoring menu still lives there and whose persist hasn't
    # yet clobbered it. Completed legacy runs have no recoverable home
    # menu — rescoring those returns an empty NormalizedMenu, same as
    # the broken pre-fix behavior.
    raw = _col(run, 'home_menu_seed')
    if not raw:
        raw = _col(run, 'full_report_json')
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raw = None
    if not isinstance(raw, dict) or not raw.get('products'):
        return NormalizedMenu(
            dispensary_id=_col(run, 'home_dispensary_id'),
            source='csv',
            read_at=datetime.now(timezone.utc),
            products=(),
            last_menu_update_at=None,
        )
    products = tuple(
        NormalizedProduct(
            id=p.get('id'),
            name=p.get('name', ''),
            brand=p.get('brand'),
            category=p.get('category', 'other'),
            size=p.get('size'),
            price_cents=p.get('price_cents'),
            thc_pct=p.get('thc_pct'),
            description=p.get('description'),
            image_url=p.get('image_url'),
            in_stock=p.get('in_stock'),
        )
        for p in (raw.get('products') or [])
        if isinstance(p, dict)
    )
    read_at = _parse_ts(raw.get('read_at')) or datetime.now(timezone.utc)
    return NormalizedMenu(
        dispensary_id=raw.get('dispensary_id') or _col(run, 'home_dispensary_id'),
        source=raw.get('source') or 'csv',
        read_at=read_at,
        products=products,
        last_menu_update_at=_parse_ts(raw.get('last_menu_update_at')),
    )


def _parse_ts(value) -> datetime | None:
    if not value:
        return None
    if isinstance(value, datetime):
        return value
    if not isinstance(value, str):
        return None
    try:
        return datetime.fromisoformat(value.replace('Z', '+00:00'))
    except ValueError:
        return None


def _col(row, key: str):
    '''Dual-shape row access — FakePool returns dicts, asyncpg returns Records.'''
    if hasattr(row, 'get'):
        return row.get(key)
    try:
        return row[key]
    except (KeyError, IndexError):
        return None


def _annotate_chassis_caveats(
    dimensions_payload: list[dict],
    positioning_chassis: dict | None,
) -> None:
    '''Issue #338: mutate dimensions_payload in place to attach chassis
    caveats where the dimension's cohort comparison is misleading on a
    chassis-driven choice.

    Today the only such case is catalog_breadth on a brand_house
    operator - banner chains run a banner-defined category roster, so
    scoring breadth against a full-line cohort reads as a fix target on
    what is actually a deliberate choice.
    '''
    if not positioning_chassis:
        return
    if positioning_chassis.get('chassis') != 'brand_house':
        return
    banner = positioning_chassis.get('banner') or 'banner'
    message = (
        f'{banner} runs a banner-defined category roster. This score '
        f'reads against the cohort breadth, not the banner roster - '
        f'treat it as directional, not a fix target.'
    )
    for dim in dimensions_payload:
        if dim.get('dimension') == 'catalog_breadth':
            dim['chassis_caveat'] = {
                'reason': 'brand_house',
                'banner': banner,
                'message': message,
            }


def _session_id_from_emails(emails_sent) -> str | None:
    '''Phase 33-10: read landraceops_sid stashed at run-create time.

    compare.py POST /runs persists ``session_id`` into the FIRST entry of
    ``emails_sent`` (the ``{kind: 'created', ...}`` marker). This lets the
    background pipeline emit ``run_completed`` events under the same
    analytics session even though the worker has no request context.

    Returns None when the session_id was not stashed (e.g. older runs
    created before this plan landed) so the caller skips the emit cleanly.
    '''
    if isinstance(emails_sent, str):
        try:
            emails_sent = json.loads(emails_sent)
        except ValueError:
            return None
    if not isinstance(emails_sent, list) or not emails_sent:
        return None
    first = emails_sent[0]
    if not isinstance(first, dict):
        return None
    sid = first.get('session_id')
    return str(sid) if isinstance(sid, str) and sid else None


def _category_breakdown(menu: NormalizedMenu) -> dict:
    '''Per-category roll-up: count, avg/min/median/max price, avg THC%, brand count.

    Iteration 3: powers the "By Category" tab + side-by-side comparisons. The
    home dispensary uses the same shape.

    Issue #104: avg_price_cents now IQR-winsorizes within each category so a
    single $0.01 sample or $9,999 placeholder cannot skew the average. min /
    max stay raw for diagnostics; median already resists outliers.

    PR 5.2 (#176): each category now carries a ``dose_unit`` flag - either
    "pct" (flower / preroll / vape / concentrate disclose THC as a percent)
    or "mg" (edible / tincture / beverage / capsule are dosed in mg per
    serving). avg_thc_pct stays in the payload (rare mg-based listings
    DO carry a thc_pct value from the source) but the FE treats it as
    meaningless on mg categories and shows "n/a (mg)" instead of the
    junk number that triggered #176.
    '''
    from api.services.scoring.dimensions.compliance_signals import (
        _is_thc_pct_category,
    )
    # image_coverage_pct was counting any
    # non-null image_url, including placeholder art
    # that polish_hygiene already flags. Result: a category with 100
    # SKUs and 90 placeholders rendered as image_coverage_pct=100 while
    # the polish card flagged 90 placeholders - the two numbers told
    # contradictory stories. Use the same _has_good_image filter as the
    # polish dimension so the category breakdown agrees with the action
    # plan.
    from api.services.scoring.dimensions.polish_hygiene import _has_good_image
    from api.services.scoring.outliers import winsorized_mean_int

    by_cat: dict[str, list[NormalizedProduct]] = {}
    for p in menu.products:
        by_cat.setdefault(p.category, []).append(p)
    out: dict[str, dict] = {}
    for cat, products in by_cat.items():
        prices = [p.price_cents for p in products if p.price_cents]
        thcs = [p.thc_pct for p in products if p.thc_pct]
        brands = {p.brand for p in products if p.brand}
        in_stock_count = sum(1 for p in products if p.in_stock is True)
        with_image = sum(1 for p in products if _has_good_image(p.image_url))
        with_size = sum(1 for p in products if p.size)
        with_desc = sum(1 for p in products if p.description)
        avg_thc_pct = round(sum(thcs) / len(thcs), 1) if thcs else None
        # PR 5.4 (#259): sanity-check the per-category average THC% against
        # the canonical sub-form floors.
        # An average below the floor signals either category mis-mapping
        # (RSO labelled as concentrate, infused-PR byproducts labelled
        # flower) or raw-cannabinoid-sum reporting in place of Total THC.
        # The FE renders a small warning icon next to the THC% number
        # whenever a flag is present.
        data_quality_flags = _category_thc_quality_flags(cat, avg_thc_pct)
        out[cat] = {
            'count': len(products),
            'avg_price_cents': winsorized_mean_int(prices),
            'min_price_cents': min(prices) if prices else None,
            'max_price_cents': max(prices) if prices else None,
            'median_price_cents': sorted(prices)[len(prices) // 2] if prices else None,
            'avg_thc_pct': avg_thc_pct,
            # PR 5.2 (#176): "pct" categories disclose THC% (flower, preroll,
            # vape, concentrate). "mg" categories are dosed in mg per serving
            # (edible, tincture, beverage, capsule, topical, accessory, plant).
            # The FE uses this flag to suppress meaningless THC% rendering
            # for mg-based categories.
            'dose_unit': 'pct' if _is_thc_pct_category(cat) else 'mg',
            'brand_count': len(brands),
            'in_stock_pct': round(100 * in_stock_count / len(products), 1) if products else 0,
            'image_coverage_pct': round(100 * with_image / len(products), 1) if products else 0,
            'size_coverage_pct': round(100 * with_size / len(products), 1) if products else 0,
            'desc_coverage_pct': round(100 * with_desc / len(products), 1) if products else 0,
            'data_quality_flags': data_quality_flags,
        }
    return out


# PR 5.4 (#259): per-category THC% floors. An average below the floor is
# unusual enough that we flag it for operator review - typical drivers
# are category mis-mapping or raw-cannabinoid-sum reporting in place of
# Total THC. Floors follow typical sub-form ranges.
_CATEGORY_THC_PCT_FLOORS: dict[str, float] = {
    'flower': 10.0,
    'preroll': 10.0,
    'vape': 30.0,
    'concentrate': 50.0,
}


def _category_thc_quality_flags(
    category: str,
    avg_thc_pct: float | None,
) -> list[str]:
    """Return data-quality flags for a category's average THC%.

    Today only emits ``{category}_thc_below_floor`` when the average sits
    below the sub-form floor for that category. The shape is a
    list so we can layer additional checks (e.g. above-ceiling, mixed
    Total-THC vs THCA reporting) without breaking the renderer.
    """
    if avg_thc_pct is None or not category:
        return []
    floor = _CATEGORY_THC_PCT_FLOORS.get(category)
    if floor is None:
        return []
    if avg_thc_pct < floor:
        return [f'{category}_thc_below_floor']
    return []


# Issue #302: dedupe leaderboard rows on (normalized chain name +
# geographic cluster). Patterns we strip from the name before
# normalizing:
#   - leading/trailing whitespace
#   - "dispensary" / "weed" / "cannabis" / "marijuana" suffixes
#   - common store-number suffixes like "#3", "(downtown)", "- Riverside"
#   - punctuation
# After normalizing, two rows count as twins if their normalized names
# match AND their miles values agree to within 0.5 mi. Falling back to
# 3.0 mi would lump chain twin locations (two real branches in one
# city); 0.5 mi catches the listing-source dupes without sweeping up
# legitimate sister stores.
_CHAIN_DEDUPE_RADIUS_MI = 0.5

_CHAIN_NAME_NOISE = re.compile(
    r"""
    \b(?:
        dispensary
        | dispensaries
        | weed
        | cannabis
        | marijuana
        | mmj
        | medical
        | recreational
        | adult[\s-]?use
        | the
        | a
    )\b
    | \#\s*\d+
    | \(\s*[^)]{1,40}\s*\)
    | -\s*[A-Za-z\s]{1,30}$
    | [^\w\s]
    """,
    re.IGNORECASE | re.VERBOSE,
)


def _normalize_chain_name(name: str) -> str:
    """Normalize a dispensary name for the chain-dedupe step. Returns a
    lowercase, single-space-collapsed string with banner-noise stripped.
    """
    if not name:
        return ''
    cleaned = _CHAIN_NAME_NOISE.sub(' ', name.lower())
    return ' '.join(cleaned.split()).strip()


def _dedupe_leaderboard_chains(
    leaderboard: list[dict],
    *,
    run_id: str,
) -> list[dict]:
    """Drop chain-twin rows. Keeps the higher-score row when a tie
    is detected.

    Two rows are twins when:
      - their normalized names match exactly, AND
      - their miles values are within _CHAIN_DEDUPE_RADIUS_MI of each
        other.

    The implementation is O(n^2) which is fine for leaderboards of
    ~10-20 rows.
    """
    if len(leaderboard) <= 1:
        return leaderboard

    rows_with_keys = [
        (idx, _normalize_chain_name(r.get('name') or ''), r)
        for idx, r in enumerate(leaderboard)
    ]
    drop_indices: set[int] = set()
    for i, (idx_i, key_i, row_i) in enumerate(rows_with_keys):
        if idx_i in drop_indices or not key_i:
            continue
        miles_i = float(row_i.get('miles') or 0.0)
        score_i = float(row_i.get('overall_score') or 0.0)
        for j in range(i + 1, len(rows_with_keys)):
            idx_j, key_j, row_j = rows_with_keys[j]
            if idx_j in drop_indices or not key_j:
                continue
            if key_i != key_j:
                continue
            miles_j = float(row_j.get('miles') or 0.0)
            if abs(miles_i - miles_j) > _CHAIN_DEDUPE_RADIUS_MI:
                continue
            score_j = float(row_j.get('overall_score') or 0.0)
            loser = idx_j if score_i >= score_j else idx_i
            drop_indices.add(loser)
            logger.info(
                'leaderboard_skip_chain_dupe',
                extra={
                    'run_id': run_id,
                    'kept_id': row_i['id'] if loser == idx_j else row_j['id'],
                    'dropped_id': row_j['id'] if loser == idx_j else row_i['id'],
                    'normalized_name': key_i,
                },
            )
            if loser == idx_i:
                # Stop comparing row_i; it's gone. The remaining row_j
                # entries will compare against later rows.
                break
    return [r for idx, r in enumerate(leaderboard) if idx not in drop_indices]


def _sku_keys(menu: NormalizedMenu) -> set[str]:
    """Coarse SKU fingerprint for gap analysis (iteration 16).

    Hashes (brand|name_token_set|category) so trivially-different listings
    of the same product (size variants, casing, punctuation) collapse to
    one key. Returns empty set when menu is None or has no products.
    """
    keys: set[str] = set()
    for p in menu.products:
        if not p.name:
            continue
        brand = (p.brand or '').lower().strip()
        name = ''.join(c if c.isalnum() else ' ' for c in p.name.lower())
        tokens = sorted(t for t in name.split() if len(t) > 2 and not t.isdigit())[:4]
        if not tokens:
            continue
        keys.add(f'{brand}|{" ".join(tokens)}|{p.category}')
    return keys


def _brand_keys(menu: NormalizedMenu) -> set[str]:
    return {p.brand.lower() for p in menu.products if p.brand}


def _top_brands(menu: NormalizedMenu, *, n: int = 5) -> list[dict]:
    '''Top N brands by SKU count for a single menu.

    Issue #323: SKU count alone conflated a 25-SKU brand with a 3-SKU
    brand that dominated a single category. Each row now carries the
    brand's strongest category share (for example, 5 SKUs total but
    half of pre-roll) so Ops Leaders see category dependence at the
    same altitude as the absolute count.
    '''
    # First pass: total SKUs per brand + per-(brand, category) tally so
    # we can derive both the headline count and the share-of-category.
    # M6 (#355): category_totals counts ALL products in the category, not
    # just brand-attributed ones, so top_category_share_pct uses the same
    # denominator as category_breakdown[cat].count. Counting only branded
    # SKUs inflated the share ~2-3x against what the rest of the report
    # shows (a brand with 30 of 50 branded SKUs read as 60%, but it is
    # really 30 of 120 total = 25%).
    total_counts: dict[str, int] = {}
    by_brand_cat: dict[str, dict[str, int]] = {}
    category_totals: dict[str, int] = {}
    for p in menu.products:
        # Category total spans every product in the category, branded or not.
        if p.category:
            cat = p.category.strip().lower()
            category_totals[cat] = category_totals.get(cat, 0) + 1
        if not p.brand:
            continue
        total_counts[p.brand] = total_counts.get(p.brand, 0) + 1
        if p.category:
            cat = p.category.strip().lower()
            by_brand_cat.setdefault(p.brand, {})[cat] = (
                by_brand_cat.setdefault(p.brand, {}).get(cat, 0) + 1
            )

    sorted_brands = sorted(
        total_counts.items(), key=lambda kv: (-kv[1], kv[0])
    )[:n]
    out: list[dict] = []
    for brand, count in sorted_brands:
        # Pick the category where this brand holds the highest share.
        # Ties on share resolve by absolute SKU count desc, then by
        # category name asc for deterministic output.
        cat_shares: list[tuple[str, int, float]] = []
        for cat, brand_in_cat in (by_brand_cat.get(brand) or {}).items():
            cat_total = category_totals.get(cat, 0)
            if cat_total <= 0:
                continue
            share_pct = 100.0 * brand_in_cat / cat_total
            cat_shares.append((cat, brand_in_cat, share_pct))
        cat_shares.sort(key=lambda t: (-t[2], -t[1], t[0]))
        row: dict = {'brand': brand, 'count': count}
        if cat_shares:
            top_cat, brand_skus, share_pct = cat_shares[0]
            row['top_category'] = top_cat
            row['top_category_sku_count'] = brand_skus
            row['top_category_share_pct'] = round(share_pct, 1)
        out.append(row)
    return out


def _home_products_for_export(menu: NormalizedMenu) -> list[dict]:
    """Compact home-menu projection persisted alongside the report.

    Used by the per-improvement CSV endpoint (#130) to reconstruct the
    affected-product list for each gap kind. We store only fields the
    CSV exporter consumes — id, name, brand, category, size, price_cents,
    thc_pct, has-description (bool), has-image (bool) — to keep the
    persisted blob small.
    """
    from api.services.scoring.dimensions.polish_hygiene import _has_good_image

    return [
        {
            'id': p.id,
            'name': p.name,
            'brand': p.brand,
            'category': p.category,
            'size': p.size,
            'price_cents': p.price_cents,
            'thc_pct': p.thc_pct,
            'description_len': len(p.description) if p.description else 0,
            # the polish_hygiene action
            # card counts both image_missing AND placeholder_image SKUs,
            # but the CSV export downstream only flagged SKUs with no
            # image_url at all. The card then promised more
            # rows than the CSV had. Mirror the polish
            # dimension's _has_good_image so the card count and the CSV
            # row count agree.
            'has_image': _has_good_image(p.image_url),
        }
        for p in menu.products
    ]


def _home_summary(menu: NormalizedMenu) -> dict:
    '''Roll-up of the home dispensary's menu used in the UI header + category tab.'''
    # Issue #301: when most SKUs ship with no brand attribution, every
    # brand-derived panel (top_brands, exclusive_brands, brand_count,
    # brand_concentration) is statistically unreliable. Surface the
    # attribution rate so the FE can render a low-confidence caveat.
    total = len(menu.products)
    attributed = sum(1 for p in menu.products if (p.brand or '').strip())
    attribution_pct = (attributed / total * 100.0) if total > 0 else 100.0
    return {
        'product_count': len(menu.products),
        'category_breakdown': _category_breakdown(menu),
        'top_brands': _top_brands(menu, n=10),
        'last_menu_update_at': (
            menu.last_menu_update_at.isoformat()
            if menu.last_menu_update_at else None
        ),
        # Issue #301: brand attribution coverage. The FE gates brand-
        # derived insights behind this so a store with most
        # brands missing doesn't get a 'TOP BRAND' headline.
        'brand_attribution_pct': round(attribution_pct, 1),
        'brand_attributed_count': attributed,
    }


def _state_context_payload(home_state: str | None) -> dict | None:
    """Issue #306: serialize the State Context block for the Summary tab.

    Renders the 5-field block from state_context.STATE_CONTEXT as plain
    JSON: regulator name + rule cite flattened, label pattern, track-and-
    trace, tax stack, last major rule change. Returns None when the
    home_state is missing or the block isn't seeded yet so the FE hides
    the panel instead of rendering a half-filled placeholder.
    """
    from api.services.scoring.state_context import state_context_for

    ctx = state_context_for(home_state)
    if ctx is None:
        return None
    return {
        'state': (home_state or '').strip().upper() or None,
        'regulator_name': ctx['regulator']['name'],
        'regulator_rule_cite': ctx['regulator']['rule_cite'],
        'label_pattern': ctx['label_pattern'],
        'track_and_trace': ctx['track_and_trace'],
        'tax_stack': ctx['tax_stack'],
        'last_major_rule_change': ctx['last_major_rule_change'],
    }


def _price_index_by_category(
    home_menu: NormalizedMenu,
    cohort_menus: list[NormalizedMenu],
) -> dict[str, dict]:
    '''Iteration 17: per-category price index against the cohort.

    For each category:
      - home_avg: home dispensary's per-category median price in cents
      - cohort_avg: median-of-medians per-category price in cents
      - index: round(100 * home_avg / cohort_avg) — 100 means parity
      - position: 'over' (>110) | 'under' (<90) | 'at' otherwise

    UI surfaces these as "you're 12% over market on flower" copy.

    Issue #304: was raw arithmetic mean (home) / raw arithmetic mean
    (cohort, SKU-weighted). The action-plan card claimed median-of-
    medians, the price_index used SKU-weighted means, so the card and
    the panel could disagree on the same payload. The shared median-of-medians helpers in
    api.services.scoring.improvements are the canonical method now;
    field name stays home_avg_cents / cohort_avg_cents for
    backwards-compat with persisted reports, but the values are medians.
    '''
    from api.services.scoring.improvements import (
        _category_avg_prices,
        _cohort_category_avg_prices,
    )

    home_by_cat = _category_avg_prices(home_menu)
    cohort_by_cat = _cohort_category_avg_prices(cohort_menus)

    # Keep the >=5 cohort observation gate so micro-cohorts don't
    # produce noisy indices. We compute per-store medians and require at
    # least 5 stores contributed to the cohort cell.
    cohort_store_count_by_cat: dict[str, int] = {}
    for m in cohort_menus:
        for p in m.products:
            if p.price_cents and p.category:
                cohort_store_count_by_cat.setdefault(p.category, 0)
        seen_cats = {p.category for p in m.products if p.price_cents and p.category}
        for cat in seen_cats:
            cohort_store_count_by_cat[cat] = cohort_store_count_by_cat.get(cat, 0) + 1

    out: dict[str, dict] = {}
    for cat, home_avg in home_by_cat.items():
        cohort_avg = cohort_by_cat.get(cat)
        if cohort_avg is None or cohort_avg <= 0:
            continue
        if cohort_store_count_by_cat.get(cat, 0) < 5:
            continue
        index = round(100 * home_avg / cohort_avg)
        if index > 110:
            position = 'over'
        elif index < 90:
            position = 'under'
        else:
            position = 'at'
        out[cat] = {
            'home_avg_cents': int(home_avg),
            'cohort_avg_cents': int(cohort_avg),
            'index': index,
            'position': position,
        }
    return out


def _cohort_freshness(cohort_menus: list[NormalizedMenu]) -> dict:
    '''Iteration 21: data-freshness disclosure for the report footer.

    Returns the oldest + newest read_at across the cohort so the UI
    can show something honest like "menus read May 5, 2026".
    '''
    if not cohort_menus:
        return {}
    times = [m.read_at for m in cohort_menus if m.read_at]
    if not times:
        return {}
    return {
        'oldest_read_at': min(times).isoformat(),
        'newest_read_at': max(times).isoformat(),
        'cohort_size': len(cohort_menus),
    }


def _median_int(values: list[int]) -> int:
    """Median of a sorted-or-unsorted int list, rounded to an int.

    L3 (#355): for even-length lists average the two central elements
    rather than taking the upper-middle. The old ``values[n // 2]``
    returned the 6th of 10 counts, not the average of the 5th and 6th. Odd-n keeps the
    single central element. Returns 0 for an empty list.
    """
    if not values:
        return 0
    ordered = sorted(values)
    n = len(ordered)
    mid = n // 2
    if n % 2 == 1:
        return int(ordered[mid])
    return int(round((ordered[mid - 1] + ordered[mid]) / 2))


def _cohort_summary(cohort_menus: list[NormalizedMenu]) -> dict:
    '''Aggregate stats across the cohort for benchmarking the home store.

    Returns avg / median / max product count, avg category coverage,
    set-union of brands, and per-category averages. The UI shows the
    home store's numbers next to these as a "you vs. cohort" delta.
    '''
    if not cohort_menus:
        return {
            'cohort_size': 0,
            'avg_product_count': 0,
            'median_product_count': 0,
            'max_product_count': 0,
            'category_avg': {},
            'unique_brand_count': 0,
        }
    counts = sorted(len(m.products) for m in cohort_menus)
    median = _median_int(counts)
    avg = int(sum(counts) / len(counts))
    # Per-category averages across the cohort.
    cat_totals: dict[str, list[int]] = {}
    cat_prices: dict[str, list[int]] = {}
    cat_thcs: dict[str, list[float]] = {}
    all_brands: set[str] = set()
    # Iter 48: per-store brand counts + per-category brand counts so the UI
    # can compare home's brand count to a meaningful per-store average
    # (the union-across-cohort number is misleading - one big set, not a
    # comparison with a single competitor).
    per_store_brand_counts: list[int] = []
    cat_brand_counts: dict[str, list[int]] = {}
    for m in cohort_menus:
        cb = _category_breakdown(m)
        for cat, stats in cb.items():
            cat_totals.setdefault(cat, []).append(stats['count'])
            if stats['avg_price_cents']:
                cat_prices.setdefault(cat, []).append(stats['avg_price_cents'])
            if stats['avg_thc_pct']:
                cat_thcs.setdefault(cat, []).append(stats['avg_thc_pct'])
            if stats.get('brand_count') is not None:
                cat_brand_counts.setdefault(cat, []).append(stats['brand_count'])
        store_brands: set[str] = set()
        for p in m.products:
            if p.brand:
                all_brands.add(p.brand)
                store_brands.add(p.brand)
        per_store_brand_counts.append(len(store_brands))
    # PR 5.2 (#176): mirror the per-menu dose_unit flag onto the cohort
    # roll-up so the FE has one source of truth - the FE never has to
    # re-derive whether a category is mg or pct based.
    from api.services.scoring.dimensions.compliance_signals import (
        _is_thc_pct_category,
    )
    category_avg: dict[str, dict] = {}
    for cat, totals in cat_totals.items():
        prices = cat_prices.get(cat, [])
        thcs = cat_thcs.get(cat, [])
        brands = cat_brand_counts.get(cat, [])
        category_avg[cat] = {
            'avg_count': int(sum(totals) / len(totals)),
            'avg_price_cents': int(sum(prices) / len(prices)) if prices else None,
            'avg_thc_pct': round(sum(thcs) / len(thcs), 1) if thcs else None,
            'avg_brand_count': int(sum(brands) / len(brands)) if brands else None,
            'dose_unit': 'pct' if _is_thc_pct_category(cat) else 'mg',
        }
    avg_brands_per_store = (
        int(sum(per_store_brand_counts) / len(per_store_brand_counts))
        if per_store_brand_counts else 0
    )
    return {
        'cohort_size': len(cohort_menus),
        'avg_product_count': avg,
        'median_product_count': median,
        'max_product_count': counts[-1],
        'category_avg': category_avg,
        'unique_brand_count': len(all_brands),
        'avg_brands_per_store': avg_brands_per_store,
    }


def _headline_insights(
    *,
    home_summary: dict,
    cohort_summary: dict,
    engine_result,
    leaderboard: list[dict] | None = None,
) -> list[dict]:
    """Iter 36: surface the 3-5 most striking patterns at the top of the report.

    Each insight is shaped { kind, headline, detail }. The UI renders them
    as the first thing the operator sees - the "story" of the menu vs the
    cohort, before drilling into improvement cards or per-dimension scores.

    PR 5.7 (#278): when `leaderboard` is supplied, the rank insight is
    computed off the leaderboard rows instead of
    `engine_result.competitor_scores`. The two sources can disagree when
    the engine silently dedupes competitors that share a menu ID
    (e.g. when two dispensary rows in seed data point at the same
    menu URL). The leaderboard is what the operator actually sees on
    the cover and "At a glance" panel, so the headline insight must
    match it.
    """
    insights: list[dict] = []

    # Catalog size vs cohort. Anchor on the cohort MEDIAN, not the mean -
    # PR 2.5 (#213): a single MSO super-store with 1,000+ SKUs in the
    # cohort can drag the mean above the actual typical operator and
    # makes the home menu look smaller than it really is. The median is
    # the resilient measure for "what does a normal competitor look
    # like in this market?".
    home_count = home_summary.get('product_count') or 0
    cohort_median = cohort_summary.get('median_product_count') or 0
    if cohort_median and home_count:
        ratio = home_count / cohort_median
        if ratio >= 1.5:
            insights.append({
                'kind': 'catalog_size',
                'tone': 'positive',
                'headline': f'You carry {ratio:.1f}x more SKUs than the typical competitor',
                'detail': (
                    f'Your menu has {home_count:,} products vs a cohort median of '
                    f'{cohort_median:,}. Breadth is a real moat - shoppers searching '
                    f'for a specific strain or brand land on you first.'
                ),
            })
        elif ratio <= 0.6:
            insights.append({
                'kind': 'catalog_size',
                'tone': 'negative',
                'headline': f'Your catalog is {round((1 - ratio) * 100)}% smaller than competitors',
                'detail': (
                    f'You list {home_count:,} products vs a cohort median of '
                    f'{cohort_median:,}. Limited selection costs you basket-builder '
                    f'shoppers comparing across stores.'
                ),
            })

    # Pricing posture across categories.
    price_index = home_summary.get('price_index') or {}
    over_cats = [(c, v) for c, v in price_index.items() if (v.get('index') or 100) > 110]
    under_cats = [(c, v) for c, v in price_index.items() if (v.get('index') or 100) < 90]
    if len(over_cats) >= 3:
        avg_over = sum(v['index'] for _, v in over_cats) / len(over_cats)
        cats = ', '.join(c for c, _ in over_cats)
        insights.append({
            'kind': 'pricing_over',
            'tone': 'negative',
            'headline': (
                f'Above market in {len(over_cats)} of {len(price_index)} '
                f'categories ({round(avg_over - 100)}% premium on average)'
            ),
            'detail': (
                f'You price above the cohort median in: {cats}. Premium '
                f'positioning works only when brand mix or service justifies '
                f'it - audit category-by-category.'
            ),
        })
    elif len(under_cats) >= 3:
        avg_under = sum(v['index'] for _, v in under_cats) / len(under_cats)
        cats = ', '.join(c for c, _ in under_cats)
        insights.append({
            'kind': 'pricing_under',
            'tone': 'positive',
            'headline': (
                f'Priced below cohort in {len(under_cats)} of {len(price_index)} '
                f'categories - check sell-through before treating as margin opportunity'
            ),
            'detail': (
                f'You price below the cohort median in: {cats} '
                f'({round(100 - avg_under)}% lower on average). If this is '
                f'intentional value-position chassis, leave it - the price is '
                f'the brand promise. If sell-through is healthy and the gap '
                f'is unintentional, you may be leaving margin on the table.'
            ),
        })

    # Brand depth.
    home_brands = len(home_summary.get('top_brands') or [])
    cohort_unique = cohort_summary.get('unique_brand_count') or 0
    cb = home_summary.get('category_breakdown') or {}
    total_home_brands = max(
        (s.get('brand_count', 0) for s in cb.values()),
        default=0,
    )
    # Iter 48: prefer the real avg_brands_per_store metric over the
    # union-divided heuristic.
    cohort_brands_per_store_est = cohort_summary.get('avg_brands_per_store') or 0
    if cohort_brands_per_store_est <= 0 and cohort_unique:
        cohort_size = max(1, cohort_summary.get('cohort_size') or 1)
        cohort_brands_per_store_est = cohort_unique // cohort_size
    if total_home_brands and cohort_brands_per_store_est:
        if total_home_brands >= cohort_brands_per_store_est * 1.5:
            insights.append({
                'kind': 'brand_depth',
                'tone': 'positive',
                'headline': (
                    f'Your largest category carries {total_home_brands} brands - '
                    f'depth advantage'
                ),
                'detail': (
                    'Brand-loyal shoppers have more reasons to land on your '
                    'menu. Lean into co-marketing with your top suppliers.'
                ),
            })

    # Where the home dispensary ranks in the cohort.
    # PR 5.7 (#278): prefer the leaderboard rows when supplied. The
    # leaderboard is what the rest of the report renders (cover,
    # "At a glance", Summary panels). engine_result.competitor_scores
    # silently dedupes competitors that share a menu ID, so its
    # length and rank disagree with the leaderboard when two cohort
    # dispensaries happen to point to the same menu (see issue #279 for
    # the seed data audit fixing those duplicates).
    leaderboard_scores: list[float] = []
    if leaderboard:
        for row in leaderboard:
            s = row.get('overall_score') if isinstance(row, dict) else None
            if isinstance(s, (int, float)):
                leaderboard_scores.append(float(s))

    competitor_scores = list(engine_result.competitor_scores or ())
    has_data = bool(leaderboard_scores or competitor_scores)
    if has_data:
        home_score = float(engine_result.overall_score)
        if leaderboard_scores:
            better = sum(1 for s in leaderboard_scores if s > home_score)
            top_score = max(leaderboard_scores, default=home_score)
            sample_size = len(leaderboard_scores)
        else:
            better = sum(
                1 for cs in competitor_scores if cs.overall_score > home_score
            )
            top_score = max(
                (cs.overall_score for cs in competitor_scores),
                default=home_score,
            )
            sample_size = len(competitor_scores)
        rank = better + 1
        # H6 (#355): the denominator counts the home store PLUS the cohort,
        # so it is ``cohort_size + 1``. Previously this was the cohort size
        # alone, which produced impossible strings like "#9 of 10" when the
        # 10 cohort members are all competitors and the home is a separate
        # 11th store. The numerator (rank = competitors_better + 1) is the
        # home's position within that combined field, so the denominator
        # must include the home. Fall back to the live sample size + 1
        # (cohort only + home) when cohort_size is missing.
        cohort_size_value = cohort_summary.get('cohort_size') or 0
        cohort_only = cohort_size_value if cohort_size_value > 0 else sample_size
        total = cohort_only + 1
        # Iter 56: surface the actual gap to #1 when home isn't #1. Concrete
        # number ("6 points behind the cohort leader") beats abstract "mid-pack".
        gap_to_top = max(0.0, top_score - home_score)
        if rank == 1:
            insights.append({
                'kind': 'rank',
                'tone': 'positive',
                'headline': f'You rank #1 of {total} in your local cohort',
                'detail': (
                    f'Overall menu score of {round(home_score)} - top of the '
                    f'market. Maintain depth + data quality to hold position '
                    f'as competitors invest in their menus.'
                ),
            })
        elif rank <= 3:
            insights.append({
                'kind': 'rank',
                'tone': 'positive',
                'headline': (
                    f'You rank #{rank} of {total} - {gap_to_top:.1f} points '
                    f'behind the cohort leader'
                ),
                'detail': (
                    f'Overall menu score of {round(home_score)} puts you in the '
                    f'top quartile. Closing the {gap_to_top:.1f}-point gap to '
                    f'#1 is what the dimension breakdown is optimized for.'
                ),
            })
        elif rank >= total - 2:
            # PR 5.9: when home scores below every cohort competitor,
            # reword the headline to a position-statement instead of a
            # bare "#last of N" string. Saturated + value-position markets
            # produce this combo regularly:
            # home is a value-positioned store with a thin menu, every
            # cohort member outscores it. H6 (#355): the trigger is now
            # "every cohort member beat the home" (``better >= cohort_only``)
            # rather than the old impossible ``rank > total``, which can no
            # longer fire once the denominator is ``cohort_size + 1``.
            if cohort_only and better >= cohort_only:
                headline = (
                    f'You score below every one of the {cohort_only} cohort '
                    f'competitors'
                )
            else:
                headline = f'You rank #{rank} of {total} in your local cohort'
            insights.append({
                'kind': 'rank',
                'tone': 'negative',
                'headline': headline,
                'detail': (
                    f'Overall menu score of {round(home_score)} sits in the '
                    f'bottom quartile - cohort leader scores {round(top_score)}. '
                    f'The improvement cards below name the fastest paths to climb.'
                ),
            })
        else:
            insights.append({
                'kind': 'rank',
                'tone': 'neutral',
                'headline': (
                    f'You rank #{rank} of {total} - {gap_to_top:.1f} points '
                    f'behind the leader'
                ),
                'detail': (
                    f'Solid mid-pack. Closing the {gap_to_top:.1f}-point gap to '
                    f'the top-3 is what the rest of this report optimizes for.'
                ),
            })

    return insights


def _json_safe_evidence(evidence) -> dict:
    '''Coerce evidence dict into plain JSON-safe primitives.'''
    if not isinstance(evidence, dict):
        return {}
    def _safe(v):
        if isinstance(v, (str, int, float, bool)) or v is None:
            return v
        if isinstance(v, (list, tuple)):
            return [_safe(x) for x in v]
        if isinstance(v, dict):
            return {str(k): _safe(x) for k, x in v.items()}
        return str(v)
    return {str(k): _safe(v) for k, v in evidence.items()}
