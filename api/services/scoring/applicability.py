"""Applicability rules: which metadata fields are required per product category.

Issue #123: counting "missing size" across the entire catalog inflates the gap
because some categories (accessories, apparel, devices, paraphernalia) don't
have a meaningful "size" attribute. Operators carrying broad merch get
unfairly penalized.

This module defines, per scoring field, which categories are "applicable".
The metadata-completeness scorer uses these maps to scope each missing-field
count to the products where the field actually matters.

Categories are matched case-insensitively, and we use a fuzzy contains match
so canonical taxonomy strings (e.g. "Vape Cartridge", "Vape Disposable") all
map to the same applicability bucket.
"""

from __future__ import annotations


# Categories where SIZE is a meaningful attribute. Products outside this set
# are excluded from the "missing size" denominator and numerator.
SIZE_APPLICABLE_CATEGORIES: set[str] = {
    'flower',
    'pre-roll',
    'preroll',
    'pre-rolls',
    'prerolls',
    'concentrate',
    'concentrates',
    'dab',
    'dabs',
    'edible',
    'edibles',
    'tincture',
    'tinctures',
    'topical',
    'topicals',
    'vape',
    'vapes',
    'vape cartridge',
    'vape cartridges',
    'vape disposable',
    'vape disposables',
    'beverage',
    'beverages',
    'capsule',
    'capsules',
}

# Categories where THC% disclosure is meaningful. Used by compliance_signals.
THC_APPLICABLE_CATEGORIES: set[str] = {
    'flower',
    'pre-roll',
    'preroll',
    'pre-rolls',
    'prerolls',
    'concentrate',
    'concentrates',
    'dab',
    'dabs',
    'edible',
    'edibles',
    'tincture',
    'tinctures',
    'vape',
    'vapes',
    'vape cartridge',
    'vape cartridges',
    'vape disposable',
    'vape disposables',
    'beverage',
    'beverages',
    'capsule',
    'capsules',
}

# Categories that are explicitly NON-applicable for both size and THC. Used as
# a fast skip when we have to choose; these are non-cannabinoid items.
ACCESSORY_LIKE_CATEGORIES: set[str] = {
    'accessory',
    'accessories',
    'apparel',
    'clothing',
    'merchandise',
    'merch',
    'device',
    'devices',
    'battery',
    'batteries',
    'paraphernalia',
    'glass',
    'lighter',
    'lighters',
    'rolling papers',
    'grinder',
    'grinders',
}


def is_size_applicable(category: str | None) -> bool:
    """Return True iff `size` is a meaningful field for products in this category.

    None / empty category defaults to True (we'd rather count missing size
    against an unclassified product than silently exclude it from scoring).
    """
    if category is None:
        return True
    cat = category.strip().lower()
    if not cat:
        return True
    if cat in ACCESSORY_LIKE_CATEGORIES:
        return False
    if cat in SIZE_APPLICABLE_CATEGORIES:
        return True
    # Default for unknown categories: apply size. Better to surface an
    # arguable miss than miss a real one.
    return True


def is_thc_applicable(category: str | None) -> bool:
    """Return True iff THC% disclosure is meaningful for products in this category."""
    if category is None:
        return True
    cat = category.strip().lower()
    if not cat:
        return True
    if cat in ACCESSORY_LIKE_CATEGORIES:
        return False
    return True


def is_brand_applicable(category: str | None) -> bool:
    """Brand is always applicable - every cannabis product has a manufacturer.

    Returning a function-shaped predicate keeps the metadata-completeness
    scorer's structure consistent for future per-field applicability rules.
    """
    return True
