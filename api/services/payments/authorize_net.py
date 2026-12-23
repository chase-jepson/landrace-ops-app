"""Authorize.net implementation of PaymentProcessor (Phase 36).

Uses the JSON variant of Authorize.net's API + the Accept Hosted form for
checkout. No SDK — the official authorizenet Python package depends on
pyxb (dead) and exposes XML-flavored APIs.

Webhook signature: HMAC-SHA512 over the raw body, header is
`X-ANET-Signature: sha512=<hex>`.

This file is split across three tasks:
  Task 5  — verify_webhook + _EVENT_MAP
  Task 7  — create_checkout_session (Accept Hosted)
  Task 8  — refund (void vs refund decision)
"""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
from typing import Any

from api.services.payments.processor import (
    CheckoutSession,
    EventType,
    ProcessorEvent,
    RefundResult,
    WebhookVerificationError,
)


# Authorize.net event-type → normalized EventType. Adding a row here
# requires updating handlers.py to dispatch on it.
_EVENT_MAP: dict[str, EventType] = {
    'net.authorize.payment.authcapture.created':    'payment.captured',
    'net.authorize.payment.refund.created':         'payment.refunded',
    # Void of unsettled transaction = refund of unsettled. Collapse to
    # 'payment.refunded' so handlers don't branch on void vs refund.
    'net.authorize.payment.void.created':           'payment.refunded',
    'net.authorize.payment.authorization.declined': 'payment.failed',
}


def _ensure_creds() -> tuple[str, str, str]:
    """Read Authorize.net credentials at call time. Raises RuntimeError
    if any is missing — keeps import-time cost zero for tests."""
    login = os.environ.get('ANET_API_LOGIN_ID', '')
    txn_key = os.environ.get('ANET_TRANSACTION_KEY', '')
    sig_key = os.environ.get('ANET_SIGNATURE_KEY', '')
    if not (login and txn_key and sig_key):
        raise RuntimeError(
            'authorize_net_creds_unset: set ANET_API_LOGIN_ID, '
            'ANET_TRANSACTION_KEY, and ANET_SIGNATURE_KEY'
        )
    return login, txn_key, sig_key


def _api_url() -> str:
    return os.environ.get(
        'ANET_API_URL',
        'https://apitest.authorize.net/xml/v1/request.api',
    )


def _hosted_form_url() -> str:
    return os.environ.get(
        'ANET_HOSTED_FORM_URL',
        'https://test.authorize.net/payment/payment',
    )


# Authorize.net error code → stable RefundResult.error_code mapping.
# E00027 / responseCode 27 = transaction not found OR last-4 mismatch
# (Authorize.net conflates them).
# E00040 = record not found.
# E00029 = transaction already refunded.
_REFUND_ERROR_CODES: dict[str, str] = {
    'E00027': 'card_last4_mismatch',
    'E00040': 'record_not_found',
    'E00029': 'already_refunded',
}


# 10 random bytes are 20 hex characters, the longest reference that
# Authorize.net accepts.
REFERENCE_BYTES = 10


class AuthorizeNetProcessor:
    """Concrete PaymentProcessor for Authorize.net."""

    name = 'authorize_net'

    async def create_checkout_session(
        self,
        *,
        amount_cents: int,
        currency: str,
        metadata: dict[str, str],
        success_url: str,
        cancel_url: str,
    ) -> CheckoutSession:
        """POST getHostedPaymentPageRequest, return token + redirect URL.

        Each call makes a new reference. Authorize.net returns it as
        merchantReferenceId in the webhook, and the webhook finds the payment
        by it. So each payment needs its own.
        """
        login, txn_key, _ = _ensure_creds()

        # Authorize.net wants amount as a string with two decimal places.
        amount_str = f'{amount_cents / 100:.2f}'

        ref_id = secrets.token_hex(REFERENCE_BYTES)

        return_options = {
            'showReceipt': False,
            'url': success_url,
            'urlText': 'Continue',
            'cancelUrl': cancel_url,
            'cancelUrlText': 'Cancel',
        }

        payload = {
            'getHostedPaymentPageRequest': {
                'merchantAuthentication': {
                    'name': login,
                    'transactionKey': txn_key,
                },
                # Authorize.net checks the order: refId follows the credentials.
                'refId': ref_id,
                'transactionRequest': {
                    'transactionType': 'authCaptureTransaction',
                    'amount': amount_str,
                    'currencyCode': currency,
                    'order': {
                        'invoiceNumber': ref_id,
                    },
                },
                'hostedPaymentSettings': {
                    'setting': [
                        {
                            'settingName': 'hostedPaymentReturnOptions',
                            'settingValue': json.dumps(return_options),
                        },
                        {
                            'settingName': 'hostedPaymentButtonOptions',
                            'settingValue': json.dumps({'text': 'Pay'}),
                        },
                        {
                            'settingName': 'hostedPaymentSecurityOptions',
                            'settingValue': json.dumps({'captcha': False}),
                        },
                    ],
                },
            }
        }

        # Lazy import keeps the module fast to load for tests that don't
        # exercise checkout (e.g. webhook-only tests).
        import httpx

        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(_api_url(), json=payload)
        resp.raise_for_status()
        body = resp.json()

        result_code = (body.get('messages') or {}).get('resultCode')
        if result_code != 'Ok':
            messages = (body.get('messages') or {}).get('message') or []
            code = messages[0].get('code') if messages else 'unknown'
            text = messages[0].get('text') if messages else 'unknown'
            raise RuntimeError(f'authorize_net_checkout_failed: {code}: {text}')

        token = body.get('token')
        if not token:
            raise RuntimeError('authorize_net_checkout_failed: no token in response')

        return CheckoutSession(
            # external_session_id = the round-trip key Authorize.net echoes
            # in payload.merchantReferenceId on every webhook event. We
            # persist this as payments.external_session_id so the webhook
            # handler can look up the row. The hosted-form token is single-
            # use redirect bait — we embed it in checkout_url and discard.
            external_session_id=ref_id,
            checkout_url=f'{_hosted_form_url()}?token={token}',
        )

    async def verify_webhook(
        self,
        *,
        raw_body: bytes,
        signature_header: str,
    ) -> ProcessorEvent:
        _, _, sig_key = _ensure_creds()

        # Header format is `sha512=<hex>`. Tolerate case variation on
        # the prefix; reject anything else as malformed.
        if not signature_header:
            raise WebhookVerificationError('missing signature header')
        prefix, _, expected = signature_header.partition('=')
        if prefix.lower() != 'sha512' or not expected:
            raise WebhookVerificationError('bad signature header format')

        actual = hmac.new(sig_key.encode(), raw_body, hashlib.sha512).hexdigest()
        if not hmac.compare_digest(actual.lower(), expected.lower()):
            raise WebhookVerificationError('signature mismatch')

        try:
            body = json.loads(raw_body)
        except (ValueError, TypeError) as e:
            raise WebhookVerificationError(f'malformed json: {e}') from e

        anet_type = body.get('eventType', '')
        normalized = _EVENT_MAP.get(anet_type)
        if normalized is None:
            # 4xx — Authorize.net stops retrying. Caller surfaces as 400.
            raise WebhookVerificationError(f'unsupported eventType: {anet_type}')

        notification_id = body.get('notificationId')
        if not notification_id:
            raise WebhookVerificationError('missing notificationId')

        payload: dict[str, Any] = body.get('payload') or {}
        # Amount: Authorize.net delivers `authAmount` in dollars (float).
        # Convert to integer cents; round to handle 1/100 fractional.
        raw_amount = payload.get('authAmount')
        amount_cents: int | None
        if raw_amount is None:
            amount_cents = None
        else:
            amount_cents = int(round(float(raw_amount) * 100))

        # cardNumber is masked (e.g. 'XXXX1111'). Last 4 is the trailing
        # digits; bail to None if shape doesn't match.
        cc = (payload.get('payment') or {}).get('creditCard') or {}
        masked = cc.get('cardNumber') or ''
        last4 = masked[-4:] if len(masked) >= 4 and masked[-4:].isdigit() else None

        return ProcessorEvent(
            processor='authorize_net',
            external_event_id=str(notification_id),
            event_type=normalized,
            external_session_id=payload.get('merchantReferenceId') or None,
            external_payment_id=str(payload.get('id')) if payload.get('id') else None,
            amount_cents=amount_cents,
            card_last4=last4,
            metadata={},
        )

    async def refund(
        self,
        *,
        external_payment_id: str,
        amount_cents: int,
        card_last4: str,
        reason: str,
    ) -> RefundResult:
        """Void if unsettled, otherwise refund. Last-4 required only for refund.

        Two POSTs: getTransactionDetails (decide path) → createTransaction
        (void or refund). On error, map Authorize.net's resultCode to a
        stable RefundResult.error_code.
        """
        login, txn_key, _ = _ensure_creds()
        import httpx

        async def _post(payload: dict) -> dict:
            async with httpx.AsyncClient(timeout=10.0) as client:
                resp = await client.post(_api_url(), json=payload)
            resp.raise_for_status()
            return resp.json()

        # 1. Look up transaction status — decides void vs refund.
        details_payload = {
            'getTransactionDetailsRequest': {
                'merchantAuthentication': {
                    'name': login,
                    'transactionKey': txn_key,
                },
                'transId': external_payment_id,
            }
        }
        details = await _post(details_payload)
        result_code = (details.get('messages') or {}).get('resultCode')
        if result_code != 'Ok':
            return _refund_error_from_messages(details)

        txn = details.get('transaction') or {}
        status = txn.get('transactionStatus', '')
        # 'capturedPendingSettlement' = unsettled, void path. Anything
        # settled (or settling) = refund path.
        is_unsettled = status == 'capturedPendingSettlement'

        amount_str = f'{amount_cents / 100:.2f}'
        if is_unsettled:
            txn_request: dict[str, Any] = {
                'transactionType': 'voidTransaction',
                'refTransId': external_payment_id,
            }
        else:
            txn_request = {
                'transactionType': 'refundTransaction',
                'amount': amount_str,
                'refTransId': external_payment_id,
                'payment': {
                    'creditCard': {
                        'cardNumber': card_last4,
                        # Authorize.net wants ANY value here; XXXX is the
                        # documented sentinel for refunds.
                        'expirationDate': 'XXXX',
                    }
                },
            }

        action_payload = {
            'createTransactionRequest': {
                'merchantAuthentication': {
                    'name': login,
                    'transactionKey': txn_key,
                },
                'transactionRequest': txn_request,
            }
        }
        action = await _post(action_payload)
        action_result_code = (action.get('messages') or {}).get('resultCode')
        if action_result_code != 'Ok':
            return _refund_error_from_messages(action)

        # Top-level Ok — but we still check transactionResponse.responseCode
        # because Authorize.net occasionally returns Ok with an inner failure.
        txn_resp = action.get('transactionResponse') or {}
        resp_code = txn_resp.get('responseCode')
        if resp_code != '1':
            return _refund_error_from_transaction_response(txn_resp)

        return RefundResult(
            success=True,
            external_refund_id=str(txn_resp.get('transId') or ''),
        )


def _refund_error_from_messages(body: dict[str, Any]) -> RefundResult:
    """Map a top-level Authorize.net error envelope to a RefundResult."""
    messages = (body.get('messages') or {}).get('message') or []
    code = messages[0].get('code') if messages else 'unknown'
    text = messages[0].get('text') if messages else 'unknown error'
    return RefundResult(
        success=False,
        error_code=_REFUND_ERROR_CODES.get(code, 'processor_error'),
        error_message=f'{code}: {text}',
    )


def _refund_error_from_transaction_response(txn_resp: dict[str, Any]) -> RefundResult:
    """Map an inner transactionResponse error to a RefundResult."""
    errors = txn_resp.get('errors') or []
    err = errors[0] if errors else {}
    raw_code = err.get('errorCode', '')
    text = err.get('errorText', 'unknown error')
    # Inner codes are integers as strings. The 'E000xx' codes only appear
    # on the outer envelope; here we get '27', '40', etc.
    code_map = {'27': 'card_last4_mismatch', '40': 'record_not_found', '29': 'already_refunded'}
    return RefundResult(
        success=False,
        error_code=code_map.get(raw_code, 'processor_error'),
        error_message=text,
    )
