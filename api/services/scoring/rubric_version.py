"""Deterministic rubric-version helper (D-10).

Format: `{git_sha}:{weights_hash}` where weights_hash is sha256(canonical(weights))[:16].
Persisted to comparison_runs.rubric_version at run creation so replays are bit-identical.

Phase 36 P5.3 (api/01 H-3): GIT_SHA is now REQUIRED in any code path that
calls ``rubric_version()`` without an explicit override. The previous
``git rev-parse`` subprocess fallback ran on every invocation in the
async request path, returned ``'unknown'`` silently when ``git`` was
missing from the Docker image, and forked-exec'd inside the event loop.
Railway sets ``GIT_SHA`` via the build hook; CI/dev should export it
manually (or pass ``git_sha=`` directly, which tests do).
"""
from __future__ import annotations

import hashlib
import json
import os
from functools import lru_cache
from pathlib import Path

# The production weights are private. Point SCORING_WEIGHTS_PATH at your own
# file to use them. The committed example has placeholder weights only.
EXAMPLE_WEIGHTS_PATH = Path(__file__).parent / 'weights.example.json'
WEIGHTS_PATH = Path(os.environ.get('SCORING_WEIGHTS_PATH') or EXAMPLE_WEIGHTS_PATH)


def _current_git_sha() -> str:
    """Return the GIT_SHA env var, raising if unset.

    No subprocess fallback — see module docstring. Production deploys
    inject this from the build context; local dev should export it in
    ``.env.local.sh`` or pass ``git_sha=`` to ``rubric_version()``.
    """
    sha = os.environ.get('GIT_SHA')
    if sha:
        return sha
    raise RuntimeError(
        'GIT_SHA env var is not set. In production this is injected by the '
        'Railway build hook; in local dev, export GIT_SHA in your shell env '
        '(e.g. `export GIT_SHA=$(git rev-parse --short=10 HEAD)`) or pass '
        'an explicit `git_sha=` argument to rubric_version().'
    )


@lru_cache(maxsize=4)
def _weights_hash_for(path: Path) -> str:
    # Hash the *parsed* JSON (not the raw file) so formatting differences
    # don't change the hash. Canonical encoding: sorted keys, no whitespace.
    with path.open('rb') as f:
        parsed = json.load(f)
    canonical = json.dumps(parsed, sort_keys=True, separators=(',', ':')).encode()
    return hashlib.sha256(canonical).hexdigest()[:16]


@lru_cache(maxsize=4)
def _load_weights_for(path: Path) -> dict[str, float]:
    with path.open('rb') as f:
        w = json.load(f)
    total = sum(w.values())
    if abs(total - 1.0) > 1e-9:
        raise ValueError(f'scoring weights must sum to 1.0 (got {total})')
    return w


def _weights_hash() -> str:
    """Return sha256(canonical(weights))[:16]."""
    # Cached on WEIGHTS_PATH so the monkeypatch test (which swaps the path
    # to a tmp file) naturally misses and re-hashes.
    return _weights_hash_for(WEIGHTS_PATH)


def rubric_version(git_sha: str | None = None) -> str:
    """Return `{git_sha}:{weights_hash}` — the value persisted to comparison_runs.rubric_version."""
    sha = git_sha if git_sha is not None else _current_git_sha()
    return f'{sha}:{_weights_hash()}'


def load_weights() -> dict[str, float]:
    """Return the dimension weight vector. Raises if sum != 1.0 within tolerance."""
    # Returns the cached dict — callers must not mutate it.
    return _load_weights_for(WEIGHTS_PATH)
