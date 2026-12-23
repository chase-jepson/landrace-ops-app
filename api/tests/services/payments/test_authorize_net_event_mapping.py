"""Lock _EVENT_MAP coverage. If Authorize.net adds new event types we
care about, this test forces the mapping update."""
import os

os.environ.setdefault('ANET_API_LOGIN_ID', 'fake')
os.environ.setdefault('ANET_TRANSACTION_KEY', 'fake')
os.environ.setdefault('ANET_SIGNATURE_KEY', '0' * 64)

from api.services.payments.authorize_net import _EVENT_MAP


def test_event_map_has_four_entries():
    """Adding/removing a row here should be a deliberate decision."""
    assert len(_EVENT_MAP) == 4


def test_authcapture_maps_to_captured():
    assert _EVENT_MAP['net.authorize.payment.authcapture.created'] == 'payment.captured'


def test_refund_maps_to_refunded():
    assert _EVENT_MAP['net.authorize.payment.refund.created'] == 'payment.refunded'


def test_void_maps_to_refunded():
    assert _EVENT_MAP['net.authorize.payment.void.created'] == 'payment.refunded'


def test_decline_maps_to_failed():
    assert _EVENT_MAP['net.authorize.payment.authorization.declined'] == 'payment.failed'
