"""GET /api/reference-guides and GET /api/reference-guides/:slug.

Reads markdown from the ``references/`` directory, including these allowlisted
subdirectories: ``cross-retail/``, ``cross-delivery/``, ``training/core/``,
``training/roles/``. Everything else (READMEs, JSON, other tooling) is skipped.

Plan 29-13: surfaced subdirectory content that was written in Phases 21-22
but never exposed through the API. Slug = basename without ``.md``. Slugs
are globally unique across the allowlisted dirs (verified 2026-04-23;
``README`` is the only collision and is filtered by the lowercase-slug
regex). Title = first H1.
"""
from __future__ import annotations

import re
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException

from api.auth import require_admin
from api.schemas import ReferenceGuideDetail, ReferenceGuideSummary

router = APIRouter()

_REFS_DIR = Path('references')
_SLUG_RE = re.compile(r'^[a-z0-9-]+$')

# Allowlisted subdirectories + the logical "section" we attach to each
# guide so the frontend can group them. Order matters only for tiebreaks
# on identical basenames (none today, but kept deterministic).
#
# Issue #26: references/ was reorganized so the disk layout mirrors the
# 10 academy sections (web-next/lib/academy-sections.ts). cross-retail/
# and cross-delivery/ collapsed into cross-industry-playbooks/. Other
# flat *.md files moved into per-section kebab-case subdirs.
_ALLOWED_SUBDIRS: list[tuple[str, str]] = [
    # Operations Academy section subdirs — flat *.md files used to live
    # at the references/ root and are now nested. The 'section' field
    # is mostly informational here; the FE's academy-sections.ts owns
    # the canonical section grouping by slug.
    ('retail-operations', 'retail-operations'),
    ('compliance-legal', 'compliance-legal'),
    ('staff-training', 'staff-training'),
    ('product-knowledge', 'product-knowledge'),
    ('finance-banking', 'finance-banking'),
    ('technology', 'technology'),
    ('marketing-brand', 'marketing-brand'),
    ('delivery-distribution', 'delivery-distribution'),
    ('events-community', 'events-community'),
    ('cross-industry-playbooks', 'cross-industry'),
    # Training subdirs.
    ('training/core', 'training-core'),
    ('training/roles', 'training-roles'),
]


def _refs_root() -> Path:
    # Allow the working-directory-scoped default but fall back to the repo
    # root next to this file if the service is started from elsewhere.
    if _REFS_DIR.exists():
        return _REFS_DIR
    here = Path(__file__).resolve().parents[2] / 'references'
    return here


def _build_summary(md: Path, section: str | None) -> ReferenceGuideSummary | None:
    slug = md.stem
    if not _SLUG_RE.match(slug):
        return None
    title = _first_h1(md) or slug.replace('-', ' ').title()
    description = _first_para(md)
    return ReferenceGuideSummary(
        slug=slug, title=title, description=description, section=section
    )


@lru_cache(maxsize=1)
def _load_catalog() -> list[ReferenceGuideSummary]:
    root = _refs_root()
    items: list[ReferenceGuideSummary] = []
    if not root.exists():
        return items
    # Top-level markdown has no explicit section — the frontend's
    # academy-sections.ts curates the 9 existing sections by slug.
    for md in sorted(root.glob('*.md')):
        summary = _build_summary(md, section=None)
        if summary:
            items.append(summary)
    # Allowlisted subdirectories.
    for subdir, section in _ALLOWED_SUBDIRS:
        subroot = root / subdir
        if not subroot.exists():
            continue
        for md in sorted(subroot.glob('*.md')):
            summary = _build_summary(md, section=section)
            if summary:
                items.append(summary)
    return items


def _first_h1(path: Path) -> str | None:
    try:
        for line in path.read_text(errors='ignore').splitlines():
            if line.startswith('# '):
                return line[2:].strip()
    except OSError:
        return None
    return None


def _first_para(path: Path) -> str | None:
    try:
        body = path.read_text(errors='ignore')
    except OSError:
        return None
    seen_h1 = False
    buf: list[str] = []
    for line in body.splitlines():
        if not seen_h1:
            if line.startswith('# '):
                seen_h1 = True
            continue
        stripped = line.strip()
        if stripped.startswith('#'):
            if buf:
                break
            continue
        if not stripped:
            if buf:
                break
            continue
        buf.append(stripped)
    para = ' '.join(buf).strip()
    return para[:240] if para else None


@router.get('/api/reference-guides', dependencies=[Depends(require_admin)])
async def list_reference_guides():
    items = _load_catalog()
    return {'data': [i.model_dump() for i in items]}


@router.get(
    '/api/reference-guides/{slug}',
    response_model=ReferenceGuideDetail,
    dependencies=[Depends(require_admin)],
)
async def get_reference_guide(slug: str) -> ReferenceGuideDetail:
    if not _SLUG_RE.match(slug):
        raise HTTPException(status_code=400, detail='invalid slug')
    root = _refs_root().resolve()
    # Search top-level first, then each allowlisted subdir. First match
    # wins (slugs are globally unique across these dirs).
    candidates = [root / f'{slug}.md'] + [
        root / subdir / f'{slug}.md' for subdir, _ in _ALLOWED_SUBDIRS
    ]
    path: Path | None = None
    for cand in candidates:
        resolved = cand.resolve()
        try:
            resolved.relative_to(root)
        except ValueError:
            continue  # path escapes references/ — skip
        if resolved.exists() and resolved.is_file():
            path = resolved
            break
    if path is None:
        raise HTTPException(status_code=404, detail='not found')
    body = path.read_text(errors='ignore')
    title = _first_h1(path) or slug.replace('-', ' ').title()
    return ReferenceGuideDetail(slug=slug, title=title, markdown=body)
