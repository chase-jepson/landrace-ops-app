"""Tests for the image-dimensions parser used by the imagery probe (#134).

Synthesizes known-dimension PNG/JPEG/WebP byte buffers via Pillow so we don't
need binary fixture files in the repo, then asserts the parser recovers the
exact dimensions and flags low-res correctly.
"""
from __future__ import annotations

import io
import struct

import pytest
from PIL import Image

from api.services.menu_ingest.image_dimensions import (
    LOW_RES_THRESHOLD_PX,
    ImageDimensions,
    ParseError,
    is_low_res,
    parse_dimensions,
)


def _encode(width: int, height: int, fmt: str, **kwargs) -> bytes:
    img = Image.new("RGB", (width, height), color=(128, 128, 128))
    buf = io.BytesIO()
    img.save(buf, format=fmt, **kwargs)
    return buf.getvalue()


# ---------- PNG ----------

def test_parse_png_square():
    data = _encode(1200, 1200, "PNG")
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=1200, height=1200)


def test_parse_png_thumbnail():
    data = _encode(100, 100, "PNG")
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=100, height=100)
    assert is_low_res(dims) is True


def test_parse_png_partial_buffer_still_works():
    # Issue #134 wants this to work on a partial download. PNG IHDR is in
    # the first 24 bytes — slice down to 32 bytes to prove we don't need
    # the full file.
    full = _encode(800, 600, "PNG")
    dims = parse_dimensions(full[:32])
    assert dims == ImageDimensions(width=800, height=600)


# ---------- JPEG ----------

def test_parse_jpeg_square():
    data = _encode(1200, 1200, "JPEG", quality=80)
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=1200, height=1200)


def test_parse_jpeg_banner():
    # 600x300 banner: short side is below 400, should flag.
    data = _encode(600, 300, "JPEG", quality=80)
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=600, height=300)
    assert is_low_res(dims) is True


def test_parse_jpeg_with_exif_segment():
    # Pillow's default JPEG includes a JFIF segment (APP0). Verifies our
    # SOF-scanner walks past pre-SOF segments correctly.
    img = Image.new("RGB", (640, 480), color=(200, 100, 50))
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=80)
    dims = parse_dimensions(buf.getvalue())
    assert dims == ImageDimensions(width=640, height=480)


# ---------- WebP ----------

def test_parse_webp_lossy():
    data = _encode(1024, 768, "WEBP", lossless=False, quality=80)
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=1024, height=768)


def test_parse_webp_lossless():
    data = _encode(640, 480, "WEBP", lossless=True)
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=640, height=480)


def test_parse_webp_extended_vp8x():
    # VP8X synthesized by hand: many encoders use it for animated/alpha
    # WebP. Build a minimal RIFF + VP8X chunk so we can verify the parser
    # without depending on which chunk Pillow picks.
    width, height = 800, 600
    vp8x_payload = (
        b"\x00\x00\x00\x00"  # 4 flag bytes
        + struct.pack("<I", width - 1)[:3]   # 24-bit LE width-1
        + struct.pack("<I", height - 1)[:3]  # 24-bit LE height-1
    )
    chunk = b"VP8X" + struct.pack("<I", len(vp8x_payload)) + vp8x_payload
    riff_payload = b"WEBP" + chunk
    data = b"RIFF" + struct.pack("<I", len(riff_payload)) + riff_payload
    dims = parse_dimensions(data)
    assert dims == ImageDimensions(width=width, height=height)


# ---------- low-res helper ----------

@pytest.mark.parametrize(
    "w,h,expected",
    [
        (100, 100, True),
        (399, 1000, True),         # short side just under threshold
        (400, 400, False),         # exact threshold passes (not below)
        (1200, 1200, False),
        (600, 300, True),          # banner
        (LOW_RES_THRESHOLD_PX - 1, LOW_RES_THRESHOLD_PX, True),
        (LOW_RES_THRESHOLD_PX, LOW_RES_THRESHOLD_PX - 1, True),
    ],
)
def test_is_low_res_threshold(w: int, h: int, expected: bool):
    assert is_low_res(ImageDimensions(width=w, height=h)) is expected


# ---------- error paths ----------

def test_parse_raises_on_unknown_format():
    with pytest.raises(ParseError):
        parse_dimensions(b"not an image at all" * 4)


def test_parse_raises_on_truncated_buffer():
    with pytest.raises(ParseError):
        parse_dimensions(b"\x89PNG\r\n\x1a\n")  # signature only, no IHDR


def test_parse_raises_on_too_short():
    with pytest.raises(ParseError):
        parse_dimensions(b"abc")
