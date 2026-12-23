"""Certificate image endpoints (PNG for sharing, PDF for download).

Renders a 1200x630 cert image identified by `id` (from
`public.certificate_view`). The same render produces both formats:

- `GET /api/cert/{id}/png` — public, used for Open Graph share previews.
- `GET /api/cert/{id}/pdf` — private (auth handled at the Next.js proxy
  layer); returns a single-page PDF wrapping the same render so members
  can download a printable cert.

No auth — certificate IDs are unguessable UUIDs and the row only exists
for completed enrollments. The Next.js cert-download route applies the
admin/owner gate before issuing the cert id to the requester.

Pillow renders this on the Railway image. Phase 30.1-06 originally used
`@vercel/og` on Next.js's edge runtime, which OpenNext on Cloudflare
Workers rejects (Phase 30.1 SPEC OAR-09). Pillow on python:3.12-slim is
the documented fallback. Wave 6 (Phase 30 org-view) added the PDF format
on the same renderer to unblock cert downloads — `@react-pdf/renderer`
also doesn't run on Workers.
"""

from __future__ import annotations

import asyncio
import io
import uuid
from datetime import date, datetime
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Response
from PIL import Image, ImageDraw, ImageFont

from api.db import get_pool

router = APIRouter()


# mint-dark theme tokens (resolved to RGB; CSS vars are not available here).
BG = (12, 14, 13)
MINT = (123, 224, 194)
TEXT_PRIMARY = (241, 239, 233)
TEXT_SECONDARY = (166, 163, 154)

CARD_W = 1200
CARD_H = 630


# Phase 36 P5.3 (api/01 H-2): cache loaded FreeTypeFont objects so each
# render doesn't re-stat the filesystem and re-parse the .ttf. Module-level
# preload happens at import (~50ms one-time cost) — deliberate trade for
# eliminating the per-request font-load on the hot Pillow path.
_FONT_CACHE: dict[tuple[int, str], ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}


def _load_font(size: int, weight: str = "regular") -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    """Pick a DejaVu Sans variant from the python:3.12-slim base image.

    Bold-italic and other weights are not needed; this app only uses regular
    and bold. Falls back to PIL's default bitmap font if DejaVu isn't present
    (e.g. local dev on macOS without the Debian fonts package), which keeps
    smoke tests viable.

    Cached in ``_FONT_CACHE`` keyed on ``(size, weight)`` so each request
    reuses a single FreeTypeFont object. Pillow's TTF objects are read-only
    once loaded; sharing across threads is safe.
    """
    key = (size, weight)
    cached = _FONT_CACHE.get(key)
    if cached is not None:
        return cached

    candidates: list[Path] = []
    if weight == "bold":
        candidates += [
            Path("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"),
            Path("/System/Library/Fonts/Supplemental/Arial Bold.ttf"),
            Path("/Library/Fonts/Arial Bold.ttf"),
        ]
    candidates += [
        Path("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"),
        Path("/System/Library/Fonts/Supplemental/Arial.ttf"),
        Path("/Library/Fonts/Arial.ttf"),
    ]
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont
    for p in candidates:
        if p.exists():
            font = ImageFont.truetype(str(p), size=size)
            break
    else:
        font = ImageFont.load_default()
    _FONT_CACHE[key] = font
    return font


# Preload the exact font set used by _build_cert_image so the first
# request doesn't pay the TTF-parse cost. Sizes/weights mirror the
# layout below; keep in sync if the layout changes.
for _size, _weight in (
    (14, "bold"),
    (14, "regular"),
    (64, "bold"),
    (22, "regular"),
    (36, "bold"),
    (18, "regular"),
    (11, "regular"),
):
    _load_font(_size, _weight)


def _measure(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.FreeTypeFont) -> tuple[int, int]:
    bbox = draw.textbbox((0, 0), text, font=font)
    return bbox[2] - bbox[0], bbox[3] - bbox[1]


def _draw_centered(
    draw: ImageDraw.ImageDraw,
    text: str,
    y: int,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    *,
    letter_spacing: int = 0,
) -> int:
    """Draw `text` horizontally centered at vertical position `y`. Returns the
    y of the bottom edge so callers can stack rows."""
    if letter_spacing == 0:
        w, h = _measure(draw, text, font)
        x = (CARD_W - w) // 2
        draw.text((x, y), text, fill=fill, font=font)
        return y + h

    # Manual letter spacing for tracking-heavy labels (e.g. uppercase eyebrow text).
    char_widths = [_measure(draw, ch, font)[0] for ch in text]
    total = sum(char_widths) + letter_spacing * max(0, len(text) - 1)
    x = (CARD_W - total) // 2
    h = _measure(draw, text, font)[1]
    for ch, cw in zip(text, char_widths, strict=False):
        draw.text((x, y), ch, fill=fill, font=font)
        x += cw + letter_spacing
    return y + h


def _wrap_to_width(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont,
    max_width: int,
) -> list[str]:
    """Greedy word-wrap. Long course titles or names should fit within the card."""
    words = text.split()
    if not words:
        return [""]
    lines: list[str] = []
    current = words[0]
    for word in words[1:]:
        candidate = f"{current} {word}"
        if _measure(draw, candidate, font)[0] <= max_width:
            current = candidate
        else:
            lines.append(current)
            current = word
    lines.append(current)
    return lines


def _build_cert_image(
    *,
    cert_id: str,
    student_name: str,
    course_title: str,
    issued_date: str,
) -> Image.Image:
    """Render the cert as a Pillow image. Returned image is shared by the
    PNG (social share) and PDF (download) responders so the two stay
    pixel-identical."""
    image = Image.new("RGB", (CARD_W, CARD_H), BG)
    draw = ImageDraw.Draw(image)

    # 1px mint border, inset 1px so the stroke renders cleanly.
    draw.rectangle(
        [(0, 0), (CARD_W - 1, CARD_H - 1)],
        outline=MINT,
        width=1,
    )

    eyebrow_font = _load_font(14, weight="bold")
    sublabel_font = _load_font(14, weight="regular")
    name_font = _load_font(64, weight="bold")
    completed_font = _load_font(22, weight="regular")
    title_font = _load_font(36, weight="bold")
    issued_font = _load_font(18, weight="regular")
    verify_font = _load_font(14, weight="regular")
    watermark_font = _load_font(11, weight="regular")

    # Vertical layout: eyebrow → sublabel → student name → "completed" →
    # course title → issued date → verify URL. Spacing matches the original
    # @vercel/og card so existing previews/screenshots stay consistent.
    y = 168
    y = _draw_centered(draw, "LANDRACE OPS", y, eyebrow_font, MINT, letter_spacing=3)
    y += 18
    y = _draw_centered(
        draw,
        "CERTIFICATE OF COMPLETION",
        y,
        sublabel_font,
        TEXT_SECONDARY,
        letter_spacing=2,
    )
    y += 30

    name_lines = _wrap_to_width(draw, student_name, name_font, CARD_W - 160)
    for line in name_lines:
        y = _draw_centered(draw, line, y, name_font, TEXT_PRIMARY)
        y += 4
    y += 18

    y = _draw_centered(draw, "completed", y, completed_font, TEXT_SECONDARY)
    y += 12

    title_lines = _wrap_to_width(draw, course_title, title_font, CARD_W - 160)
    for line in title_lines:
        y = _draw_centered(draw, line, y, title_font, MINT)
        y += 4
    y += 24

    y = _draw_centered(draw, f"Issued {issued_date}", y, issued_font, TEXT_SECONDARY)
    y += 6
    _draw_centered(
        draw,
        f"Verify at landraceops.com/cert/{cert_id}",
        y,
        verify_font,
        TEXT_SECONDARY,
    )

    # Watermark: cert id printed faint at bottom-right for anti-abuse forensics.
    watermark = cert_id
    ww, wh = _measure(draw, watermark, watermark_font)
    draw.text(
        (CARD_W - ww - 32, CARD_H - wh - 24),
        watermark,
        fill=TEXT_SECONDARY,
        font=watermark_font,
    )

    return image


def _render_cert_png(**kwargs: Any) -> bytes:
    image = _build_cert_image(**kwargs)
    buf = io.BytesIO()
    image.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def _render_cert_pdf(**kwargs: Any) -> bytes:
    """Render the same cert layout as a single-page PDF. Pillow saves PDF
    natively without external deps — the underlying image becomes one page
    sized to its pixel dimensions at 72 DPI."""
    image = _build_cert_image(**kwargs)
    buf = io.BytesIO()
    image.save(buf, format="PDF", resolution=200.0)
    return buf.getvalue()


async def _fetch_cert_row(pool, cert_id: str):
    """Shared cert-row lookup for PNG and PDF endpoints. Returns the row or
    raises 404."""
    try:
        parsed_id = uuid.UUID(cert_id)
    except (ValueError, AttributeError) as exc:
        raise HTTPException(status_code=404, detail={"error": "not_found"}) from exc

    # route through the SECURITY DEFINER function so the
    # FastAPI path stays consistent with the web-next anon path. The pool
    # connects as the schema-owner role (which would bypass the view's
    # invoker grants anyway), but using the RPC keeps a single audit point
    # and survives any future move to a service-role JWT transport.
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            select id, completed_at, display_name, course_title, course_slug
            from public.get_certificate_by_id($1)
            """,
            parsed_id,
        )

    if row is None:
        raise HTTPException(status_code=404, detail={"error": "not_found"})

    return row


def _format_issued_date(value: Any) -> str:
    """certificate_view.completed_at is timestamptz; asyncpg returns datetime.

    `%-d` (no zero pad) is GNU libc only — Windows + musl render an empty
    string. Format day-of-month manually for portability (review L-6).
    """
    if isinstance(value, (datetime, date)):
        return f'{value.strftime("%B")} {value.day}, {value.year}'
    return str(value)


@router.get("/api/cert/{cert_id}/png")
async def cert_png(cert_id: str, pool=Depends(get_pool)) -> Response:
    """Render a certificate PNG. Public; no auth required."""
    row = await _fetch_cert_row(pool, cert_id)
    student_name = row["display_name"] or "Operations Academy Graduate"
    issued_date = _format_issued_date(row["completed_at"])

    # Phase 36 P5.3 (api/01 H-2): offload Pillow rasterization to a
    # worker thread so the FastAPI event loop isn't blocked for the
    # ~150-300ms render window. Critical for the public OG-share
    # endpoint where a single Twitter/Slack share fans out to many
    # concurrent crawler requests.
    png_bytes = await asyncio.to_thread(
        _render_cert_png,
        cert_id=str(row["id"]),
        student_name=student_name,
        course_title=row["course_title"],
        issued_date=issued_date,
    )

    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )


@router.get("/api/cert/{cert_id}/pdf")
async def cert_pdf(cert_id: str, pool=Depends(get_pool)) -> Response:
    """Render a certificate PDF for download.

    Auth: the cert id is unguessable; the Next.js proxy at
    `/api/cert/by-user-course` validates the requester (admin of the
    target user's org, or the target themselves) before forwarding here.
    Returns a single-page A4-ish PDF with the same render as the PNG.
    """
    row = await _fetch_cert_row(pool, cert_id)
    student_name = row["display_name"] or "Operations Academy Graduate"
    issued_date = _format_issued_date(row["completed_at"])

    # Phase 36 P5.3 (api/01 H-2): offload to worker thread (same
    # rationale as the PNG path).
    pdf_bytes = await asyncio.to_thread(
        _render_cert_pdf,
        cert_id=str(row["id"]),
        student_name=student_name,
        course_title=row["course_title"],
        issued_date=issued_date,
    )

    # Filename: course-slug + first 8 of cert id, e.g. core-cannabis-3a4f.pdf
    raw_slug = row["course_slug"] or "certificate"
    safe_slug = "".join(ch if ch.isalnum() or ch == "-" else "-" for ch in raw_slug)
    filename = f"landrace-ops-cert-{safe_slug}-{str(row['id'])[:8]}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            # private — this is a download, not a cached share.
            "Cache-Control": "private, max-age=0, no-store",
            "Content-Disposition": f'attachment; filename="{filename}"',
        },
    )
