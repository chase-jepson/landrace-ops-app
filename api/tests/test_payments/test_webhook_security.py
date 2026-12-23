"""Webhook signature failures + replay safety."""
from __future__ import annotations

import os
import pytest

os.environ.setdefault('ANET_API_LOGIN_ID', 'fake')
os.environ.setdefault('ANET_TRANSACTION_KEY', 'fake')
os.environ.setdefault('ANET_SIGNATURE_KEY', '0' * 64)

from fastapi.testclient import TestClient

from api.main import app
from api.services.payments.processor import WebhookVerificationError
from api.tests.services.payments.fakes import FakeProcessor

# Reuse the FakeConn / FakePool from test_webhook.py
from api.tests.test_payments.test_webhook import FakeConn, FakePool


def test_invalid_signature_returns_400_and_writes_nothing(monkeypatch):
    fake_proc = FakeProcessor()
    fake_proc.verify_should_raise = WebhookVerificationError('signature mismatch')
    fake_conn = FakeConn()

    from api.routers import payments as payments_router
    monkeypatch.setattr(payments_router, '_get_processor', lambda: fake_proc)
    monkeypatch.setattr(payments_router, '_get_pool_dep', lambda: FakePool(fake_conn))

    client = TestClient(app)
    r = client.post(
        '/api/payments/authorize-net/webhook',
        content=b'{}',
        headers={'X-ANET-Signature': 'sha512=tampered'},
    )
    assert r.status_code == 400
    # No DB writes
    assert fake_conn.executes == []
