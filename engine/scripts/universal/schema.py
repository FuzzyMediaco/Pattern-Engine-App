"""DesignIntent schema — multimodal inputs collapse into one generative brief.

The engine never looks up a fixed pattern SKU. It synthesizes geometry from
this brief + body measurements + skill level.
"""
from __future__ import annotations

import math
import re
from typing import Any

SPEC_VERSION = 1

FAMILIES = frozenset({
    'clothing', 'home', 'soft_toy', 'accessory', 'unknown',
})

# Soft categories the synthesizer understands as construction strategies.
# These are algorithms, not product SKUs.
CATEGORIES = frozenset({
    'skirt', 'pants', 'shorts', 'top', 'dress', 'robe', 'cape', 'apron',
    'blanket', 'pillow', 'runner', 'curtain',
    'softie', 'octopus', 'plush_animal',
    'bag', 'pouch', 'scarf', 'scrunchie', 'bib',
    'generic_panel',
})

SILHOUETTES = frozenset({
    'fitted', 'a_line', 'gathered', 'circle', 'wrap', 'boxy', 'pencil',
    'relaxed', 'straight', 'flared', 'unknown',
})

SLEEVES = frozenset({'none', 'cut_on', 'short', 'long', 'unknown'})
CLOSURES = frozenset({'none', 'elastic', 'wrap', 'zip', 'buttons', 'unknown'})
LENGTH_CLASSES = frozenset({
    'mini', 'knee', 'midi', 'ankle', 'floor', 'crop', 'hip', 'tunic', 'unknown',
})


class SpecError(ValueError):
    pass


def empty_spec() -> dict:
    return {
        'version': SPEC_VERSION,
        'family': 'unknown',
        'category': 'generic_panel',
        'silhouette': 'unknown',
        'sleeves': 'none',
        'closure': 'unknown',
        'length_class': 'unknown',
        'title': 'Custom pattern',
        'notes': '',
        'quiz': {},
        'vision': {},
        'style': {},
        'features': [],
        'confidence': 0.0,
    }


def _str(value: Any, name: str, allowed: frozenset | None = None, default: str = '') -> str:
    if value is None or value == '':
        value = default
    if not isinstance(value, str):
        raise SpecError(f'{name} must be text.')
    value = value.strip()
    if allowed is not None and value not in allowed:
        raise SpecError(f'{name} is not a supported construction cue.')
    return value


def _num(value: Any, name: str, low: float, high: float, default: float | None = None) -> float | None:
    if value is None or value == '':
        return default
    if type(value) not in (int, float) or isinstance(value, bool) or not math.isfinite(value):
        raise SpecError(f'{name} must be a finite number.')
    value = float(value)
    if value < low - 1e-8 or value > high + 1e-8:
        raise SpecError(f'{name} must be between {low:g} and {high:g}.')
    return value


def _mapping(value: Any, name: str) -> dict:
    if value is None:
        return {}
    if not isinstance(value, dict):
        raise SpecError(f'{name} must be an object.')
    return value


def validate_spec(raw: Any) -> dict:
    """Normalize a generative brief. Unknown decorative keys are dropped."""
    if not isinstance(raw, dict):
        raise SpecError('Design brief must be a JSON object.')
    version = raw.get('version', SPEC_VERSION)
    if version != SPEC_VERSION:
        raise SpecError('Unsupported design-brief version.')

    family = _str(raw.get('family', 'unknown'), 'family', FAMILIES, 'unknown')
    category = _str(raw.get('category', 'generic_panel'), 'category', CATEGORIES, 'generic_panel')
    silhouette = _str(raw.get('silhouette', 'unknown'), 'silhouette', SILHOUETTES, 'unknown')
    sleeves = _str(raw.get('sleeves', 'none'), 'sleeves', SLEEVES, 'none')
    closure = _str(raw.get('closure', 'unknown'), 'closure', CLOSURES, 'unknown')
    length_class = _str(raw.get('length_class', 'unknown'), 'length_class', LENGTH_CLASSES, 'unknown')

    title = raw.get('title', 'Custom pattern')
    if not isinstance(title, str) or not 1 <= len(title.strip()) <= 80:
        raise SpecError('Title must be 1–80 characters.')
    title = title.strip()
    if not re.fullmatch(r"[A-Za-z0-9 _.,'()\-]+", title):
        raise SpecError('Title uses unsupported characters.')

    notes = raw.get('notes', '')
    if notes is None:
        notes = ''
    if not isinstance(notes, str) or len(notes) > 2000:
        raise SpecError('Notes must be at most 2000 characters.')

    features = raw.get('features', [])
    if features is None:
        features = []
    if not isinstance(features, list) or len(features) > 24:
        raise SpecError('Features list is too large.')
    clean_features = []
    for item in features:
        if not isinstance(item, str) or not item.strip() or len(item) > 40:
            raise SpecError('Each feature must be short text.')
        clean_features.append(item.strip().lower())

    style = _mapping(raw.get('style'), 'style')
    clean_style = {}
    for key, value in style.items():
        if not isinstance(key, str) or not re.fullmatch(r'[a-z_]{1,32}', key):
            raise SpecError('Style keys must be short snake_case labels.')
        if isinstance(value, bool):
            clean_style[key] = value
        elif type(value) in (int, float) and not isinstance(value, bool) and math.isfinite(value):
            clean_style[key] = float(value)
        elif isinstance(value, str) and len(value) <= 40:
            clean_style[key] = value.strip()
        else:
            raise SpecError(f'Style field {key} has an unsupported value.')

    confidence = _num(raw.get('confidence', 0), 'confidence', 0, 1, 0) or 0.0

    return {
        'version': SPEC_VERSION,
        'family': family,
        'category': category,
        'silhouette': silhouette,
        'sleeves': sleeves,
        'closure': closure,
        'length_class': length_class,
        'title': title,
        'notes': notes.strip(),
        'quiz': _mapping(raw.get('quiz'), 'quiz'),
        'vision': _mapping(raw.get('vision'), 'vision'),
        'style': clean_style,
        'features': clean_features,
        'confidence': confidence,
    }
