"""Universal multimodal pattern compiler — generative, not a preset library."""
from .compile import compile_spec, measurement_keys_for
from .schema import SPEC_VERSION, empty_spec, validate_spec
from .synthesize import required_measurements, synthesize

__all__ = [
    'compile_spec',
    'measurement_keys_for',
    'required_measurements',
    'synthesize',
    'validate_spec',
    'empty_spec',
    'SPEC_VERSION',
]
