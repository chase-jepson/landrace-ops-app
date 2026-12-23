"""Parse image dimensions from the first ~32KB of bytes.

Issue #134: flag thumbnails (<400px in either dimension) as low-resolution
during the imagery probe. PNG, JPEG, and WebP all expose width+height in
the first few KB of the file so we don't need a full download.

Format references:
- PNG: 8-byte signature, then IHDR chunk at byte offset 8. Width = bytes 16-19,
  height = bytes 20-23 (both big-endian uint32).
- JPEG: Start-of-Frame markers (SOF0/SOF2/etc.) carry height (2 bytes BE) then
  width (2 bytes BE), 5 bytes after the marker. We scan for SOF markers,
  skipping over other segments by reading their length field.
- WebP: VP8/VP8L/VP8X chunks live inside a RIFF container starting at byte 12.
  Each chunk encodes dimensions slightly differently:
    * VP8 (lossy): width+height embedded in the bitstream header at chunk
      byte 6-9, low 14 bits of two LE uint16s.
    * VP8L (lossless): chunk byte 1-4, packed (14 bits each) in LE.
    * VP8X (extended): chunk byte 4-9, two 24-bit LE values, MINUS 1.
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class ImageDimensions:
    width: int
    height: int


class ParseError(ValueError):
    """Raised when the byte buffer doesn't match a known image format."""


# JPEG SOF markers we treat as authoritative (per JPEG spec table B.1).
# We skip SOFx values 4 (DHT) and 8 (reserved/JPG); the rest carry
# height+width in the same layout.
_JPEG_SOF_MARKERS = frozenset(
    [0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF]
)


def parse_dimensions(data: bytes) -> ImageDimensions:
    """Parse (width, height) from a partial image byte buffer.

    Args:
        data: First ~32KB of an image file. Must include the format header.

    Raises:
        ParseError: format unknown or header truncated.
    """
    if len(data) < 12:
        raise ParseError("buffer too short to detect format")

    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return _parse_png(data)
    if data[:3] == b"\xff\xd8\xff":
        return _parse_jpeg(data)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return _parse_webp(data)
    raise ParseError("unrecognized image signature")


def _parse_png(data: bytes) -> ImageDimensions:
    # IHDR is the first chunk and is fixed: 4 bytes length, 4 bytes 'IHDR',
    # then 13 bytes of data starting with width(4)+height(4) BE.
    if len(data) < 24 or data[12:16] != b"IHDR":
        raise ParseError("PNG missing IHDR")
    width = int.from_bytes(data[16:20], "big")
    height = int.from_bytes(data[20:24], "big")
    return ImageDimensions(width=width, height=height)


def _parse_jpeg(data: bytes) -> ImageDimensions:
    # Skip the initial SOI (0xFFD8). Walk segment-by-segment looking for an SOF.
    pos = 2
    n = len(data)
    while pos < n - 9:
        if data[pos] != 0xFF:
            raise ParseError(f"JPEG segment alignment lost at byte {pos}")
        # Some encoders pack multiple 0xFF padding bytes before the marker.
        while pos < n and data[pos] == 0xFF:
            pos += 1
        if pos >= n:
            raise ParseError("JPEG truncated before marker")
        marker = data[pos]
        pos += 1
        # Standalone markers (no length): SOI/EOI/RSTn — none should appear
        # mid-stream pre-SOS, but be defensive.
        if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
            continue
        if pos + 2 > n:
            raise ParseError("JPEG truncated reading segment length")
        seg_len = int.from_bytes(data[pos : pos + 2], "big")
        if marker in _JPEG_SOF_MARKERS:
            # Layout after length: precision(1) + height(2) + width(2)
            if pos + 7 > n:
                raise ParseError("JPEG SOF truncated")
            height = int.from_bytes(data[pos + 3 : pos + 5], "big")
            width = int.from_bytes(data[pos + 5 : pos + 7], "big")
            return ImageDimensions(width=width, height=height)
        # Skip segment payload (seg_len includes the 2 length bytes themselves).
        pos += seg_len
    raise ParseError("JPEG SOF marker not found in buffer")


def _parse_webp(data: bytes) -> ImageDimensions:
    # RIFF header: 'RIFF'(4) + filesize(4) + 'WEBP'(4) = 12 bytes.
    # Followed by a chunk: 4-byte FourCC + 4-byte LE size + payload.
    if len(data) < 30:
        raise ParseError("WebP buffer too short")
    chunk_fourcc = data[12:16]
    if chunk_fourcc == b"VP8 ":
        # Lossy: skip 14 bytes (chunk header 8 + frame tag 3 + start code 3),
        # then width/height in two LE uint16s (low 14 bits each).
        if len(data) < 30:
            raise ParseError("VP8 chunk truncated")
        width = int.from_bytes(data[26:28], "little") & 0x3FFF
        height = int.from_bytes(data[28:30], "little") & 0x3FFF
        return ImageDimensions(width=width, height=height)
    if chunk_fourcc == b"VP8L":
        # Lossless: signature byte 0x2F at offset 20, then 4 bytes of packed
        # dimensions: width-1 in 14 bits, height-1 in 14 bits, LE.
        if len(data) < 25 or data[20] != 0x2F:
            raise ParseError("VP8L signature byte missing")
        bits = int.from_bytes(data[21:25], "little")
        width = (bits & 0x3FFF) + 1
        height = ((bits >> 14) & 0x3FFF) + 1
        return ImageDimensions(width=width, height=height)
    if chunk_fourcc == b"VP8X":
        # Extended: 4 bytes flags, then canvas width-1 (24-bit LE) + height-1.
        if len(data) < 30:
            raise ParseError("VP8X chunk truncated")
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
        return ImageDimensions(width=width, height=height)
    raise ParseError(f"unknown WebP chunk type: {chunk_fourcc!r}")


LOW_RES_THRESHOLD_PX = 400


def is_low_res(dims: ImageDimensions) -> bool:
    """A product image is low-res if either dimension is under 400px.

    Per the issue: a 600x300 banner counts as low-res because the short
    side is too small for product cards. Equivalently: min(w,h) < 400.
    """
    return dims.width < LOW_RES_THRESHOLD_PX or dims.height < LOW_RES_THRESHOLD_PX
