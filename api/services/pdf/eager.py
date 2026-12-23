"""Eager PDF render orchestration.

When a paid run completes, the executor enqueues a Procrastinate task
that calls into this module. We render the print page to PDF, upload
to R2, and persist (pdf_url, pdf_generated_at) on comparison_runs.

The on-click endpoint stays as a synchronous fallback for cache-miss /
old-run scenarios.
"""
from __future__ import annotations

import logging
import os
from datetime import datetime, timezone

from asyncpg import Pool

logger = logging.getLogger(__name__)


def _slug_for(name: str | None) -> str:
    base = (name or 'report').lower().replace(' ', '-')
    cleaned = ''.join(ch for ch in base if ch.isalnum() or ch == '-').strip('-')
    return cleaned or 'report'


async def render_and_persist_pdf(pool: Pool, run_id: str) -> str | None:
    """Render the report PDF, upload to R2, write the URL onto the run.

    Returns the download URL on success, None if the run is no longer
    eligible (deleted, refunded to free, etc.). Raises on render or
    upload failure so Procrastinate retries.
    """
    from api.services.pdf.render_token import mint_token
    from api.services.pdf.renderer import render_report_pdf
    from api.services.r2.client import put_object

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            '''
            select cr.id, cr.tier, cr.status, cr.completed_at,
                   cr.pdf_url, cr.pdf_generated_at,
                   d.name as home_name
            from comparison_runs cr
            left join dispensaries d on d.id = cr.home_dispensary_id
            where cr.id = $1
            ''',
            run_id,
        )

    if row is None:
        logger.info('eager_pdf: run not found run_id=%s', run_id)
        return None
    if row['tier'] != 'paid':
        logger.info('eager_pdf: skip non-paid run_id=%s tier=%s', run_id, row['tier'])
        return None
    if row['status'] != 'completed':
        logger.info(
            'eager_pdf: skip non-completed run_id=%s status=%s',
            run_id, row['status'],
        )
        return None
    if row['pdf_url']:
        logger.info('eager_pdf: already rendered run_id=%s', run_id)
        return row['pdf_url']

    token = mint_token(run_id)
    logger.info('eager_pdf: rendering run_id=%s', run_id)
    pdf_bytes = await render_report_pdf(run_id, token)

    slug = _slug_for(row['home_name'])
    completed_at = row['completed_at'] or datetime.now(timezone.utc)
    date_part = completed_at.strftime('%Y-%m-%d')
    filename = f'{slug}-{date_part}.pdf'
    key = f'market-scan-pdfs/{run_id}/{filename}'

    bucket = os.environ.get('PDF_R2_BUCKET') or os.environ.get('R2_BUCKET_NAME')
    await put_object(
        key, pdf_bytes, content_type='application/pdf', bucket=bucket,
        # Force browser download instead of inline rendering (R2 public URLs
        # ignore the <a download> attribute cross-origin without this).
        content_disposition=f'attachment; filename="{filename}"',
    )

    public_base = os.environ.get('PDF_PUBLIC_BASE_URL', '').rstrip('/')
    download_url = f'{public_base}/{key}' if public_base else key

    async with pool.acquire() as conn:
        await conn.execute(
            '''
            update comparison_runs
            set pdf_url = $2, pdf_generated_at = now()
            where id = $1
            ''',
            run_id, download_url,
        )

    logger.info(
        'eager_pdf: persisted run_id=%s url=%s size=%d',
        run_id, download_url, len(pdf_bytes),
    )
    return download_url
