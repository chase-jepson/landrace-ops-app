"""Email templates for paid-run lifecycle.

One live template, with an HTML + plaintext variant:

  - ``run_completed`` — sent after a successful scoring pass by the pipeline
    executor (api.services.pipeline.executor).

Removed (Phase 3.7 review H-1, H-3, M-4):

  - ``paid_run_queued`` — was sent after the Stripe checkout webhook (Plan
    32-08). Phase 36 swapped Stripe for Authorize.net and the new handler
    does not call it; removed as dead code.
  - ``run_refunded`` — was sent when the quality gate failed in 32-08. The
    quality gate was removed in 32-uat and no current pipeline path triggers
    a refund email; removed as dead code.

Design choices:

  - ``string.Template.safe_substitute`` instead of Jinja. Variables are
    simple (run_id, score, names, URLs); a full templating engine is
    unnecessary dep weight for a single email template.
  - ``html.escape`` runs on every user-supplied value before it lands in
    the HTML variant (T-31-09-01). The plaintext variant omits escaping —
    text is text, not markup.
  - ``PUBLIC_BASE_URL`` is read from env at module load (the URL base is
    environment-wide and doesn't vary per-send).
"""
from __future__ import annotations

import html
import os
from dataclasses import dataclass
from string import Template


PUBLIC_BASE_URL = os.environ.get('PUBLIC_BASE_URL', 'https://landraceops.com')


@dataclass(frozen=True)
class EmailTemplate:
    subject: str
    html: str
    text: str


# ---------------------------------------------------------------------------
# run_completed — sent after a successful scoring pass
# ---------------------------------------------------------------------------

_RUN_COMPLETED_HTML = Template('''\
<!doctype html>
<html><body style="font-family: -apple-system, sans-serif; max-width: 560px; margin: 0 auto;">
  <h2>Your report is ready</h2>
  <p>Overall score: <strong>$score</strong> / 100</p>
  <p>Your top competitor this month: <strong>$top_competitor</strong></p>
  <p><a href="$report_url" style="background: #111; color: #fff; padding: 10px 16px;
    text-decoration: none; border-radius: 4px;">Open report</a></p>
  <p style="color: #999; font-size: 12px;">Run id: $run_id &middot; Landrace Ops</p>
</body></html>
''')

_RUN_COMPLETED_TEXT = Template('''\
Your report is ready.

Overall score: $score / 100
Top competitor: $top_competitor

Open report: $report_url

Run id: $run_id
-- Landrace Ops
''')


def _render_score(x: float) -> str:
    return f'{x:.1f}'


# ---------------------------------------------------------------------------
# Public renderers
# ---------------------------------------------------------------------------

def render_run_completed(
    run_id: str,
    overall_score: float,
    top_competitor: str,
    report_url: str,
) -> EmailTemplate:
    score = _render_score(overall_score)
    html_ctx = {
        'run_id': html.escape(run_id),
        'score': html.escape(score),
        'top_competitor': html.escape(top_competitor),
        'report_url': html.escape(report_url, quote=True),
    }
    text_ctx = {
        'run_id': run_id,
        'score': score,
        'top_competitor': top_competitor,
        'report_url': report_url,
    }
    return EmailTemplate(
        subject='Your market comparison report is ready',
        html=_RUN_COMPLETED_HTML.safe_substitute(html_ctx),
        text=_RUN_COMPLETED_TEXT.safe_substitute(text_ctx),
    )
