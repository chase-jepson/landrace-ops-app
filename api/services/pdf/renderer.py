"""Render the market-scan report to PDF via headless Chromium.

Issue #131: replace the browser's Save-as-PDF flow with a server-rendered
PDF that's pre-formatted, paginated, and stored in R2 so operators can
download a polished file (and so we can attach a cover page + ToC in
follow-up tickets #91 / #93).

Strategy:
- Web ships a public `/market-scan/report/{id}/print?token=...` route
  that renders the same components as the auth'd page but pulls the
  payload via the public token-verify endpoint (no Supabase cookies).
- This module spins up a Chromium tab, loads that URL, waits for a
  render-complete marker, then calls page.pdf().
- We open a fresh browser per PDF.

Notes on print formatting: page.pdf honors the `@media print` block
already in `web-next/app/globals.css` and the `print:` Tailwind variants
sprinkled across PaidReportView. No extra CSS is injected here.
"""
from __future__ import annotations

import logging
import os
from urllib.parse import urlencode

logger = logging.getLogger(__name__)

_RENDER_COMPLETE_SELECTOR = '[data-pdf-ready=\"true\"]'
_RENDER_TIMEOUT_MS = 60_000


def _public_base_url() -> str:
    return os.environ.get('PUBLIC_BASE_URL', 'https://landraceops.com').rstrip('/')


async def render_report_pdf(run_id: str, render_token: str) -> bytes:
    """Render the print-only report page to PDF and return the bytes.

    Caller is responsible for uploading to R2 and minting a download URL.
    Raises on Playwright failure so the API surfaces a 500 with context.
    """
    from playwright.async_api import async_playwright

    qs = urlencode({'token': render_token})
    print_url = f'{_public_base_url()}/market-scan/report/{run_id}/print?{qs}'
    logger.info('Rendering PDF for run_id=%s url=%s', run_id, print_url)

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        try:
            context = await browser.new_context(
                viewport={'width': 1280, 'height': 1800},
            )
            page = await context.new_page()
            try:
                response = await page.goto(
                    print_url, wait_until='networkidle', timeout=_RENDER_TIMEOUT_MS,
                )
                # If the page itself 4xx'd, fail fast with a clear error
                # instead of waiting 60s for a selector that will never
                # appear inside the Next.js error page.
                status = response.status if response else None
                if status is None or status >= 400:
                    body_preview = ''
                    try:
                        text = await page.content()
                        body_preview = text[:600]
                    except Exception:  # noqa: BLE001
                        pass
                    raise RuntimeError(
                        f'print_page_http_{status or "no_response"}: '
                        f'url={print_url} body_preview={body_preview!r}'
                    )
                # The print page sets data-pdf-ready=\"true\" once all
                # client-side hydration has resolved (see PrintReportView).
                # state="attached" because the marker is positioned off-screen
                # (left:-10000) — Playwright's default state="visible" treats
                # off-screen elements as hidden and would time out forever.
                await page.wait_for_selector(
                    _RENDER_COMPLETE_SELECTOR,
                    timeout=_RENDER_TIMEOUT_MS,
                    state='attached',
                )
                # Chromium does not auto-flip to print media for
                # page.pdf(); without this, every `print:hidden` Tailwind
                # variant and `@media print` rule is ignored, so the AppShell
                # sidebar + topbar bleed into the PDF as the lighter
                # bg-bg-elevated frame the user reported.
                await page.emulate_media(media='print')
                pdf_bytes = await page.pdf(
                    format='Letter',
                    print_background=True,
                    margin={'top': '0.5in', 'right': '0.5in', 'bottom': '0.5in', 'left': '0.5in'},
                    prefer_css_page_size=True,
                )
                return pdf_bytes
            finally:
                await page.close()
                await context.close()
        finally:
            await browser.close()
