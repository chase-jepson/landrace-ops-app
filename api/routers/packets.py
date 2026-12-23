"""Packets — curated reference bundles. GET /api/packets lists them;
GET /api/packets/:slug/download streams a ZIP of the manifest files.

Pattern 5 (RESEARCH.md): in-memory zipfile assembled on demand so manifest
edits take effect immediately.
"""
from __future__ import annotations

import io
import json
import re
import zipfile
from functools import lru_cache
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from api.schemas import PacketSummary

router = APIRouter()

_MANIFEST = Path('api/packets.json')
_REFS_DIR = Path('references')
_SLUG_RE = re.compile(r'^[a-z0-9-]+$')


def _manifest_path() -> Path:
    if _MANIFEST.exists():
        return _MANIFEST
    return Path(__file__).resolve().parents[1] / 'packets.json'


def _refs_root() -> Path:
    if _REFS_DIR.exists():
        return _REFS_DIR
    return Path(__file__).resolve().parents[2] / 'references'


@lru_cache(maxsize=1)
def _load_manifest() -> list[dict]:
    path = _manifest_path()
    if not path.exists():
        return []
    return json.loads(path.read_text())


@router.get('/api/packets')
async def list_packets():
    items = [
        PacketSummary(
            slug=p['slug'],
            title=p['title'],
            description=p['description'],
            file_count=len(p.get('files', [])),
        ).model_dump()
        for p in _load_manifest()
    ]
    return {'data': items}


@router.get('/api/packets/{slug}/download')
async def download_packet(slug: str) -> StreamingResponse:
    if not _SLUG_RE.match(slug):
        raise HTTPException(status_code=400, detail='invalid slug')
    packet = next(
        (p for p in _load_manifest() if p['slug'] == slug),
        None,
    )
    if not packet:
        raise HTTPException(status_code=404, detail='not found')

    root = _refs_root().resolve()
    buf = io.BytesIO()
    written = 0
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as z:
        for fname in packet.get('files', []):
            # Reject absolute paths or traversal outside references/
            if fname.startswith('/') or '..' in fname.split('/'):
                continue
            # Issue #26: references/ was reorganized so .md files live in
            # per-section subdirs (retail-operations/, compliance-legal/,
            # etc.) instead of at the root. The packet manifest still
            # carries bare filenames - resolve them by looking in the
            # root first (back-compat), then walking subdirs. First hit
            # wins. Bare filename arcname keeps download URLs stable.
            fpath: Path | None = None
            direct = (root / fname).resolve()
            try:
                direct.relative_to(root)
                if direct.exists() and direct.is_file():
                    fpath = direct
            except ValueError:
                continue
            if fpath is None:
                for candidate in root.rglob(fname):
                    try:
                        candidate.resolve().relative_to(root)
                    except ValueError:
                        continue
                    if candidate.is_file():
                        fpath = candidate
                        break
            if fpath is not None:
                z.write(fpath, arcname=fname)
                written += 1
    # The reference library is private and does not ship with the source.
    # Say so instead of sending an empty ZIP.
    if not written:
        raise HTTPException(status_code=404, detail='reference content is not included')
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type='application/zip',
        headers={
            'Content-Disposition': f'attachment; filename="{slug}.zip"',
        },
    )
