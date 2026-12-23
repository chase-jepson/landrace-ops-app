"""Issue #338: chassis caveats decorate the catalog_breadth dimension
result when the home is a brand_house operator.

Without this, Example Banner Springfield (brand_house chassis, banner-narrow shelf)
got catalog_breadth normalized=0 against a full-line cohort, which read
as a fix target on what's actually a deliberate banner choice.
"""
from __future__ import annotations

from api.services.pipeline.executor import _annotate_chassis_caveats


class TestAnnotateChassisCaveats:
    def test_brand_house_chassis_decorates_catalog_breadth(self) -> None:
        payload = [
            {'dimension': 'catalog_breadth', 'raw_score': 70.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
            {'dimension': 'merchandising', 'raw_score': 40.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
        ]
        chassis = {'chassis': 'brand_house', 'banner': 'Example Banner'}
        _annotate_chassis_caveats(payload, chassis)

        breadth = next(d for d in payload if d['dimension'] == 'catalog_breadth')
        assert 'chassis_caveat' in breadth
        assert breadth['chassis_caveat']['reason'] == 'brand_house'
        assert breadth['chassis_caveat']['banner'] == 'Example Banner'
        assert 'Example Banner runs a banner-defined' in breadth['chassis_caveat']['message']
        # 'directional' is the load-bearing word per the issue spec.
        assert 'directional' in breadth['chassis_caveat']['message']

    def test_brand_house_does_not_decorate_other_dimensions(self) -> None:
        """Only catalog_breadth carries the caveat today. Other
        dimensions (merchandising, pricing, etc.) measure something the
        chassis doesn't direct, so the comparison stays valid."""
        payload = [
            {'dimension': 'catalog_breadth', 'raw_score': 70.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
            {'dimension': 'merchandising', 'raw_score': 40.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
            {'dimension': 'pricing_competitiveness', 'raw_score': 45.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
        ]
        _annotate_chassis_caveats(
            payload,
            {'chassis': 'brand_house', 'banner': 'Example Banner'},
        )
        merch = next(d for d in payload if d['dimension'] == 'merchandising')
        pricing = next(d for d in payload if d['dimension'] == 'pricing_competitiveness')
        assert 'chassis_caveat' not in merch
        assert 'chassis_caveat' not in pricing

    def test_non_brand_house_chassis_does_nothing(self) -> None:
        """Premium, value, medical, lifestyle, undifferentiated,
        vendor_concentrated chassis don't trigger the caveat - their
        breadth scores compare cleanly to a full-line cohort."""
        for slug in ('lifestyle', 'premium', 'value_volume', 'medical',
                     'undifferentiated', 'vendor_concentrated'):
            payload = [
                {'dimension': 'catalog_breadth', 'raw_score': 70.0,
                 'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
            ]
            _annotate_chassis_caveats(payload, {'chassis': slug})
            assert 'chassis_caveat' not in payload[0], (
                f'{slug} should not trigger the caveat'
            )

    def test_missing_chassis_payload_does_nothing(self) -> None:
        """Legacy / no-chassis runs pass through unmodified."""
        payload = [
            {'dimension': 'catalog_breadth', 'raw_score': 70.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
        ]
        _annotate_chassis_caveats(payload, None)
        assert 'chassis_caveat' not in payload[0]

    def test_brand_house_with_missing_banner_uses_fallback_label(self) -> None:
        """Defensive: if the chassis result somehow lacks a banner field,
        the caveat copy substitutes 'banner' so the message stays
        grammatical."""
        payload = [
            {'dimension': 'catalog_breadth', 'raw_score': 50.0,
             'normalized_score': 0.0, 'weight': 0.125, 'evidence': {}},
        ]
        _annotate_chassis_caveats(payload, {'chassis': 'brand_house'})
        caveat = payload[0]['chassis_caveat']
        assert caveat['banner'] == 'banner'
        assert 'banner runs a banner-defined' in caveat['message']
