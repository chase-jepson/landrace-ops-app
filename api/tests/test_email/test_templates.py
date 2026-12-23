"""Tests for api.services.email.templates — live lifecycle templates.

Behaviours:

  1. ``render_run_completed`` formats the overall score to one decimal.
  2. The plaintext variant is non-empty and contains no HTML tags.

Phase 3.7 review (H-1, H-3, M-4) removed the dead ``paid_run_queued`` and
``run_refunded`` templates; their tests were dropped with them.
"""
from __future__ import annotations

import re

from api.services.email.templates import (
    EmailTemplate,
    render_run_completed,
)


_HTML_TAG_RE = re.compile(r'<[^>]+>')


def test_run_completed_formats_score_one_decimal():
    tmpl = render_run_completed(
        run_id='run-1',
        overall_score=72.487,
        top_competitor='Competitor Co.',
        report_url='https://landraceops.com/compare/runs/run-1',
    )
    assert isinstance(tmpl, EmailTemplate)
    # One-decimal rounding.
    assert '72.5' in tmpl.html
    assert '72.5' in tmpl.text
    # Not two decimals — guard against ``{:.2f}`` drift.
    assert '72.49' not in tmpl.html


def test_run_completed_escapes_user_input():
    """XSS defence (T-31-09-01) — competitor names are user-derived."""
    attack = '<script>alert(1)</script>'
    tmpl = render_run_completed(
        run_id='run-1',
        overall_score=72.0,
        top_competitor=attack,
        report_url='https://landraceops.com/compare/runs/run-1',
    )
    # The raw <script> must not appear in the HTML variant — proves escape.
    assert '<script>alert(1)</script>' not in tmpl.html
    assert '&lt;script&gt;alert(1)&lt;/script&gt;' in tmpl.html


def test_plaintext_variant_has_no_html_tags():
    tmpl = render_run_completed(
        run_id='r1',
        overall_score=75.0,
        top_competitor='Foo',
        report_url='https://landraceops.com/compare/runs/r1',
    )
    assert tmpl.text.strip(), f'text variant empty for subject={tmpl.subject!r}'
    assert not _HTML_TAG_RE.search(tmpl.text), (
        f'text variant contained HTML tag: {tmpl.text!r}'
    )
    assert tmpl.subject.strip(), 'subject must not be empty'
