"""Turn the category text of a menu row into one of the scoring categories.

The text is split into words, and each category lists the words that point to
it. Categories are tried in order, from the product form a shopper would name
first to the plain plant material. So "Live Resin Vape" is a vape, "Rosin
Gummies" is an edible, and "Infused Flower Joint" is a pre-roll.
"""
from __future__ import annotations

import re

OTHER = 'other'

_WORDS_BY_CATEGORY: tuple[tuple[str, frozenset[str]], ...] = tuple(
    (category, frozenset(words.split()))
    for category, words in (
        ('accessory', 'accessory apparel battery gear glass grinder lighter merch '
                      'merchandise paper pipe tray'),
        ('preroll', 'preroll joint blunt'),
        ('vape', 'vape vaporizer cartridge cart disposable pod'),
        ('beverage', 'beverage drink seltzer soda tea coffee'),
        ('capsule', 'capsule softgel tablet pill'),
        ('edible', 'edible gummy chocolate candy cookie brownie mint baked chew'),
        ('topical', 'topical balm cream lotion salve patch transdermal'),
        ('tincture', 'tincture sublingual drop'),
        ('concentrate', 'concentrate extract resin rosin wax shatter badder budder '
                        'crumble sauce sugar diamond hash kief dab'),
        ('tincture', 'oil'),  # after the line above, so "Hash Oil" is a concentrate
        ('plant', 'plant clone seed seedling'),
        ('flower', 'flower bud'),
    )
)

_PRE_ROLL = re.compile(r'\bpre[\s_-]*roll(?:ed|s)?\b')
_WORD = re.compile(r'[a-z]+')


def _with_singulars(word: str) -> set[str]:
    forms = {word, word.removesuffix('s'), word.removesuffix('es')}
    if word.endswith('ies'):
        forms.add(f'{word[:-3]}y')
    return forms


def category_for(text: str | None) -> str:
    """Return the first category that a word in ``text`` points to, or 'other'."""
    joined = _PRE_ROLL.sub('preroll', (text or '').lower())
    words = set().union(*map(_with_singulars, _WORD.findall(joined)))
    for category, expected in _WORDS_BY_CATEGORY:
        if words & expected:
            return category
    return OTHER
