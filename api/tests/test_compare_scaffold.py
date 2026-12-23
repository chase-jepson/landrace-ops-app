"""Phase 32 Wave 0 smoke test. Guarantees test infra boots."""
from __future__ import annotations

from pathlib import Path

import pytest

FIXTURES_DIR = Path(__file__).parent / 'fixtures'


def test_fixtures_directory_exists():
    assert FIXTURES_DIR.is_dir()


def test_phase31_deps_importable():
    # Deps installed via Task 1.
    import playwright  # noqa: F401
    import procrastinate  # noqa: F401
    import stripe  # noqa: F401
    import email_validator  # noqa: F401
