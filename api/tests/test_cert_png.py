"""Unit tests for api.routers.cert_png.

Pure-rendering tests — no DB. Confirms the PNG renderer produces a valid
1200x630 image and that the route returns 404 when the underlying view has
no row.
"""

from __future__ import annotations

import struct
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.db import get_pool
from api.routers import cert_png


def _png_dimensions(buf: bytes) -> tuple[int, int]:
    """Width and height live at bytes 16..24 in the PNG IHDR chunk."""
    return struct.unpack(">II", buf[16:24])


def test_render_cert_png_produces_valid_1200x630_image() -> None:
    png = cert_png._render_cert_png(
        cert_id="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        student_name="Chase Jepson",
        course_title="Core Cannabis: What Is Cannabis",
        issued_date="April 25, 2026",
    )
    assert png[:8] == b"\x89PNG\r\n\x1a\n"  # PNG magic bytes
    w, h = _png_dimensions(png)
    assert w == 1200
    assert h == 630
    # Sanity: the rendered file should be a non-trivial size; an empty image
    # would compress to a few hundred bytes.
    assert len(png) > 5000


def test_render_cert_png_handles_long_names() -> None:
    """Long student names should wrap rather than overflow."""
    png = cert_png._render_cert_png(
        cert_id="11111111-2222-3333-4444-555555555555",
        student_name="Maximilian Alexandrov-Petrowski-Vandenberg III",
        course_title="A Very Long Course Title That Would Probably Overflow A Single Line",
        issued_date="December 31, 2026",
    )
    w, h = _png_dimensions(png)
    assert w == 1200
    assert h == 630


@pytest.mark.asyncio
async def test_cert_png_route_returns_404_for_invalid_uuid() -> None:
    """certificate_view.id is uuid; non-UUID input must 404 instead of letting
    asyncpg raise InvalidTextRepresentation → 500. The DB must not be hit."""
    fake_conn = MagicMock()
    fake_conn.fetchrow = AsyncMock(return_value=None)

    fake_pool = MagicMock()
    fake_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=fake_conn)
    fake_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    app = FastAPI()
    app.include_router(cert_png.router)
    app.dependency_overrides[get_pool] = lambda: fake_pool

    with TestClient(app) as client:
        resp = client.get("/api/cert/nope-not-real/png")

    assert resp.status_code == 404
    fake_conn.fetchrow.assert_not_awaited()


@pytest.mark.asyncio
async def test_cert_png_route_returns_404_when_view_empty() -> None:
    """The route must 404 when certificate_view has no row for a valid UUID —
    not crash, not 500, and not render a PNG with empty fields."""
    fake_conn = MagicMock()
    fake_conn.fetchrow = AsyncMock(return_value=None)

    fake_pool = MagicMock()
    fake_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=fake_conn)
    fake_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    app = FastAPI()
    app.include_router(cert_png.router)
    app.dependency_overrides[get_pool] = lambda: fake_pool

    with TestClient(app) as client:
        resp = client.get("/api/cert/00000000-0000-0000-0000-000000000000/png")

    assert resp.status_code == 404
    fake_conn.fetchrow.assert_awaited_once()


@pytest.mark.asyncio
async def test_cert_png_route_returns_image_with_cache_headers() -> None:
    """Happy path: the route returns image/png with the immutable cache header
    when certificate_view has a matching row."""
    from datetime import datetime, timezone

    fake_row: dict[str, Any] = {
        "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        "completed_at": datetime(2026, 4, 25, 12, 0, 0, tzinfo=timezone.utc),
        "display_name": "Chase Jepson",
        "course_title": "Core Cannabis: What Is Cannabis",
        "course_slug": "core-cannabis",
    }
    fake_conn = MagicMock()
    fake_conn.fetchrow = AsyncMock(return_value=fake_row)

    fake_pool = MagicMock()
    fake_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=fake_conn)
    fake_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    app = FastAPI()
    app.include_router(cert_png.router)
    app.dependency_overrides[get_pool] = lambda: fake_pool

    with TestClient(app) as client:
        resp = client.get(f"/api/cert/{fake_row['id']}/png")

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "image/png"
    assert "max-age=31536000" in resp.headers["cache-control"]
    assert resp.headers["cache-control"].startswith("public")
    w, h = _png_dimensions(resp.content)
    assert (w, h) == (1200, 630)


def test_render_cert_pdf_produces_valid_pdf_bytes() -> None:
    """PDF render should reuse the same image and emit a valid PDF byte stream."""
    pdf = cert_png._render_cert_pdf(
        cert_id="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        student_name="Chase Jepson",
        course_title="Core Cannabis: What Is Cannabis",
        issued_date="April 25, 2026",
    )
    # PDF magic header
    assert pdf[:5] == b"%PDF-"
    # Single-page PDFs from Pillow are typically tens of KB; 1KB would
    # indicate an empty render.
    assert len(pdf) > 5000


@pytest.mark.asyncio
async def test_cert_pdf_route_returns_pdf_with_attachment_disposition() -> None:
    """Happy path: the route returns application/pdf with a download
    Content-Disposition and a private cache header."""
    from datetime import datetime, timezone

    fake_row: dict[str, Any] = {
        "id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
        "completed_at": datetime(2026, 4, 25, 12, 0, 0, tzinfo=timezone.utc),
        "display_name": "Chase Jepson",
        "course_title": "Core Cannabis: What Is Cannabis",
        "course_slug": "core-cannabis",
    }
    fake_conn = MagicMock()
    fake_conn.fetchrow = AsyncMock(return_value=fake_row)

    fake_pool = MagicMock()
    fake_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=fake_conn)
    fake_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    app = FastAPI()
    app.include_router(cert_png.router)
    app.dependency_overrides[get_pool] = lambda: fake_pool

    with TestClient(app) as client:
        resp = client.get(f"/api/cert/{fake_row['id']}/pdf")

    assert resp.status_code == 200
    assert resp.headers["content-type"] == "application/pdf"
    # Private — should not be cached publicly.
    assert "no-store" in resp.headers["cache-control"]
    # Filename includes course slug + cert id prefix.
    disp = resp.headers["content-disposition"]
    assert "attachment" in disp
    assert "core-cannabis" in disp
    assert resp.content[:5] == b"%PDF-"


@pytest.mark.asyncio
async def test_cert_pdf_route_returns_404_when_view_empty() -> None:
    fake_conn = MagicMock()
    fake_conn.fetchrow = AsyncMock(return_value=None)

    fake_pool = MagicMock()
    fake_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=fake_conn)
    fake_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=None)

    app = FastAPI()
    app.include_router(cert_png.router)
    app.dependency_overrides[get_pool] = lambda: fake_pool

    with TestClient(app) as client:
        resp = client.get("/api/cert/00000000-0000-0000-0000-000000000000/pdf")

    assert resp.status_code == 404
    fake_conn.fetchrow.assert_awaited_once()
