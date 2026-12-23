from __future__ import annotations

import re

from api.trivia.sessions import generate_anon_session_token, is_valid_token


def test_token_is_url_safe():
    token = generate_anon_session_token()
    assert re.fullmatch(r'[A-Za-z0-9_-]{32,64}', token)


def test_token_is_unique_per_call():
    t1 = generate_anon_session_token()
    t2 = generate_anon_session_token()
    assert t1 != t2


def test_is_valid_token_rejects_garbage():
    assert not is_valid_token('')
    assert not is_valid_token('too-short')
    assert not is_valid_token('a' * 200)
    assert not is_valid_token('contains spaces and shit')


def test_is_valid_token_accepts_generated():
    assert is_valid_token(generate_anon_session_token())
