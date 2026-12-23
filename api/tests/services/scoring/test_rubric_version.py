"""Tests for api.services.scoring.rubric_version (Wave 11 M-1).

Phase 36 P5.3 (api/01 H-3) replaced the original ``git rev-parse``
subprocess fallback with a strict env-var lookup. The new ``_current_git_sha``
ONLY reads ``GIT_SHA`` and raises if unset — there is no subprocess call to
fall back to. These tests pin the post-fix behavior.

Note on the audit ask: the audit text references a ``subprocess.FileNotFoundError``
fallback. Production code no longer calls ``subprocess.run`` here, so the
"git not on PATH" branch is now expressed as the env-var-missing RuntimeError.
The test names below reflect the actual current contract; the spirit of the
M-1 ask (pin the fragile-fallback behavior) is satisfied.
"""
from __future__ import annotations

import pytest

from api.services.scoring import rubric_version as rv


def test_current_git_sha_returns_env_value_when_set(monkeypatch: pytest.MonkeyPatch) -> None:
    # Arrange
    monkeypatch.setenv('GIT_SHA', 'deadbeefcafe1234')

    # Act
    sha = rv._current_git_sha()

    # Assert
    assert sha == 'deadbeefcafe1234'


def test_current_git_sha_does_not_invoke_subprocess(monkeypatch: pytest.MonkeyPatch) -> None:
    """The post-Phase-36 implementation has NO subprocess fallback. If
    ``GIT_SHA`` is set, ``subprocess.run`` must never fire (preserves the
    "no fork-exec inside the event loop" guarantee that motivated the fix).
    """
    # Arrange
    monkeypatch.setenv('GIT_SHA', 'env-sha-abc')

    called = {'n': 0}

    def boom(*args: object, **kwargs: object) -> None:
        called['n'] += 1
        raise AssertionError('subprocess.run must not be called when GIT_SHA is set')

    import subprocess
    monkeypatch.setattr(subprocess, 'run', boom)

    # Act
    sha = rv._current_git_sha()

    # Assert
    assert sha == 'env-sha-abc'
    assert called['n'] == 0


def test_current_git_sha_raises_when_env_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    """No subprocess fallback — env-missing must raise rather than silently
    return ``'unknown'``. This is the post-Phase-36 contract; previously the
    function returned ``'unknown'`` when ``git`` was missing from the image
    and that masked deploy misconfigurations.
    """
    # Arrange
    monkeypatch.delenv('GIT_SHA', raising=False)

    # Act / Assert
    with pytest.raises(RuntimeError, match='GIT_SHA env var is not set'):
        rv._current_git_sha()


def test_rubric_version_uses_explicit_git_sha_override(monkeypatch: pytest.MonkeyPatch) -> None:
    """The ``git_sha=`` kwarg short-circuits the env lookup entirely so the
    env can be unset without raising."""
    # Arrange
    monkeypatch.delenv('GIT_SHA', raising=False)

    # Act
    version = rv.rubric_version(git_sha='explicit-sha')

    # Assert
    assert version.startswith('explicit-sha:')
    # 16-char weights hash suffix.
    assert len(version.split(':', 1)[1]) == 16


def test_rubric_version_format_is_sha_colon_weights_hash(monkeypatch: pytest.MonkeyPatch) -> None:
    # Arrange
    monkeypatch.setenv('GIT_SHA', 'abc123')

    # Act
    version = rv.rubric_version()

    # Assert: ``{git_sha}:{weights_hash[:16]}``
    sha, weights = version.split(':', 1)
    assert sha == 'abc123'
    assert len(weights) == 16
    assert all(c in '0123456789abcdef' for c in weights)


def test_weights_hash_is_lru_cached_across_calls(tmp_path) -> None:
    """api/01 L-3: ``_weights_hash_for`` opens + parses ``weights.json``;
    that work should happen at most once per (canonical) path. The
    ``lru_cache`` decorator means subsequent calls on the same Path return
    the memoized digest without re-reading the file.
    """
    # Arrange — point at a tmp file we can mutate after the first call.
    weights_file = tmp_path / 'weights.json'
    weights_file.write_text('{"completeness": 1.0}', encoding='utf-8')
    rv._weights_hash_for.cache_clear()

    # Act — first call hashes the on-disk content.
    first = rv._weights_hash_for(weights_file)
    # Mutate the file. If the result was uncached, this would change the hash.
    weights_file.write_text('{"completeness": 0.5, "images": 0.5}', encoding='utf-8')
    second = rv._weights_hash_for(weights_file)

    # Assert — cached value returned on the second call.
    assert first == second
    info = rv._weights_hash_for.cache_info()
    assert info.hits >= 1
    assert info.misses == 1


def test_load_weights_is_lru_cached_across_calls(tmp_path) -> None:
    """``_load_weights_for`` is also cached — the parsed dict is reused
    instead of re-validating the sum on every call.
    """
    # Arrange
    weights_file = tmp_path / 'weights.json'
    weights_file.write_text('{"completeness": 1.0}', encoding='utf-8')
    rv._load_weights_for.cache_clear()

    # Act
    first = rv._load_weights_for(weights_file)
    weights_file.write_text('{"completeness": 0.5, "images": 0.5}', encoding='utf-8')
    second = rv._load_weights_for(weights_file)

    # Assert — same dict object identity after the cache hit.
    assert first is second
    info = rv._load_weights_for.cache_info()
    assert info.hits >= 1
    assert info.misses == 1
