"""Compile a generative request into a patternkit draft + instruction meta."""
from __future__ import annotations

from .schema import SPEC_VERSION, validate_spec
from .synthesize import required_measurements, synthesize


def compile_spec(measurements: dict, spec_raw: dict, level: int = 4) -> dict:
    """Validate intent, synthesize geometry, return draft dict for patternkit.make()."""
    spec = validate_spec(spec_raw)
    body = {k: float(v) for k, v in measurements.items() if v not in (None, '')}
    draft = synthesize(body, spec, level=level)
    draft['_spec'] = spec
    return draft


def measurement_keys_for(spec_raw: dict) -> list[str]:
    spec = validate_spec(spec_raw)
    return required_measurements(spec.get('category') or 'generic_panel')


__all__ = ['compile_spec', 'measurement_keys_for', 'SPEC_VERSION']
