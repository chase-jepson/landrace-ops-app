"""Test fixtures for /api/admin/* read-side routes (Plan 33-09).

The shared ``admin_user`` + ``admin_client`` fixtures live in the parent
``api/tests/conftest.py`` (moved 2026-04-29) so non-admin route tests
that gate behind ``require_admin`` (e.g., reference guides) can also use
them. Tests that exercise the auth gate itself (401 / 403 / JWKS
rotation) use the parent ``client`` + ``db_pool`` fixtures directly
without overriding ``require_admin``.
"""
from __future__ import annotations
