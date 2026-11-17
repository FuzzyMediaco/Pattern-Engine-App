"""Same-origin HTTP wrapper around the deterministic, verified pattern engine.

One deployment worker is deliberate: the capacity semaphore is process-local.
Each build has its own child process and temporary directory. All child-created
scratch files inherit that directory; timeout kills the entire process group.
"""
from __future__ import annotations

from dataclasses import dataclass
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
from urllib.parse import urlsplit

import anyio
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from .catalog import CATALOG, PROJECT_BY_ID

ROOT = Path(__file__).resolve().parents[1]
MAX_BODY = 48 * 1024
MAX_OUTPUT = 30 * 1024 * 1024
MAX_PREVIEW = 2 * 1024 * 1024
ENGINE_SCRIPTS = ROOT / 'engine' / 'scripts'
if str(ENGINE_SCRIPTS) not in sys.path:
    sys.path.insert(0, str(ENGINE_SCRIPTS))
import measure as measure_mod  # noqa: E402
from universal.schema import validate_spec as validate_design_spec, SpecError  # noqa: E402


def env_int(name: str, default: int, low: int, high: int) -> int:
    value = int(os.environ.get(name, str(default)))
    if not low <= value <= high:
        raise ValueError(f'{name} must be between {low} and {high}')
    return value


JOB_TIMEOUT = env_int('PATTERN_JOB_TIMEOUT', 90, 10, 180)
MAX_CONCURRENT = env_int('PATTERN_MAX_CONCURRENT', 1, 1, 4)
GATE = threading.BoundedSemaphore(MAX_CONCURRENT)
TMP_DIR = os.environ.get('PATTERN_TMP_DIR') or None
if TMP_DIR and (not Path(TMP_DIR).is_absolute() or not Path(TMP_DIR).is_dir()):
    raise ValueError('PATTERN_TMP_DIR must name an existing absolute directory')
ALLOWED_ORIGINS = frozenset(x.strip().rstrip('/') for x in
                          os.environ.get('PATTERN_ALLOWED_ORIGINS', '').split(',') if x.strip())
for origin in ALLOWED_ORIGINS:
    parsed = urlsplit(origin)
    if parsed.scheme not in ('http', 'https') or not parsed.netloc or parsed.path or parsed.query or parsed.fragment:
        raise ValueError('PATTERN_ALLOWED_ORIGINS entries must be exact HTTP(S) origins')


def _normalize_origin(scheme: str, host: str) -> str:
    scheme = (scheme or 'https').split(',')[0].strip().lower()
    host = (host or '').split(',')[0].strip().lower()
    if scheme == 'https' and host.endswith(':443'):
        host = host[:-4]
    if scheme == 'http' and host.endswith(':80'):
        host = host[:-3]
    return f'{scheme}://{host}'.rstrip('/')


def request_public_origin(request: Request) -> str:
    """Public site origin, using proxy headers when the app sits behind a host."""
    proto = request.headers.get('x-forwarded-proto') or request.url.scheme or 'https'
    host = (
        request.headers.get('x-forwarded-host')
        or request.headers.get('host')
        or request.url.netloc
    )
    return _normalize_origin(proto, host)


def origin_allowed(request: Request, origin: str | None) -> bool:
    """Allow same-site requests even when the ASGI URL is an internal proxy target."""
    if not origin:
        return True
    origin = origin.strip().rstrip('/')
    if origin in ALLOWED_ORIGINS:
        return True
    public = request_public_origin(request)
    if origin == public:
        return True
    # Match host even if the edge terminates TLS and inner scheme differs.
    return bool(urlsplit(origin).netloc) and urlsplit(origin).netloc.lower() == urlsplit(public).netloc.lower()


class ValidationError(ValueError):
    pass


class GenerationError(Exception):
    def __init__(self, status: int, detail: str):
        self.status = status
        self.detail = detail
        super().__init__(detail)


@dataclass(frozen=True)
class PatternResult:
    data: bytes
    filename: str
    pages: int
    validation: str


def _mapping(value, name: str) -> dict:
    if not isinstance(value, dict):
        raise ValidationError(f'{name} must be a JSON object.')
    return value


def _number(value, name: str, low: float, high: float) -> float:
    if type(value) not in (int, float) or not math.isfinite(value):
        raise ValidationError(f'{name} must be a finite number.')
    if value < low - 1e-8 or value > high + 1e-8:
        raise ValidationError(f'{name} must be between {low:g} and {high:g}.')
    return float(value)


def _validate_generate(raw: dict, units: str, paper: str, level: int, fabric_width: float) -> dict:
    """Generative path: DesignIntent + measurements → brand-new pattern."""
    try:
        spec = validate_design_spec(raw.get('spec') or raw.get('options', {}).get('spec') or {})
    except SpecError as exc:
        raise ValidationError(str(exc)) from None
    name = raw.get('name', spec.get('title') or 'Custom pattern')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not re.fullmatch(r"[A-Za-z0-9 _.,'()\-]+", name):
        raise ValidationError('Title must be 1-80 characters using basic letters, numbers, spaces or . , ( ) - apostrophes.')
    factor = 2.54 if units == 'cm' else 1
    measurements = _mapping(raw.get('measurements', {}), 'Measurements')
    known = measure_mod.FIELDS
    # Finished-size aliases for soft toys / bags / home goods (also may collide with
    # body field names like height/head — soft categories always use finished bounds).
    soft_aliases = {'width', 'height', 'insert', 'depth', 'strap_len', 'head'}
    soft_categories = {
        'octopus', 'softie', 'plush_animal', 'bag', 'pouch', 'pillow', 'blanket',
        'curtain', 'runner', 'apron', 'scarf', 'scrunchie', 'bib', 'generic_panel',
    }
    use_soft = spec.get('category') in soft_categories
    allowed_extra = soft_aliases
    extra = set(measurements) - set(known) - allowed_extra
    if extra:
        raise ValidationError('Unsupported measurement fields: ' + ', '.join(sorted(extra)))
    normalized = {}
    for key, value in measurements.items():
        if use_soft and key in soft_aliases:
            num = _number(value, key, 1 * factor, 120 * factor)
            normalized[key] = round(num / factor, 10)
        elif key in known:
            label, _help, lo, hi = known[key]
            num = _number(value, label, lo * factor, hi * factor)
            normalized[key] = round(num / factor, 10)
        else:
            # width/insert/depth/strap_len for mixed briefs — inches after conversion
            num = _number(value, key, 1 * factor, 120 * factor)
            normalized[key] = round(num / factor, 10)
    # Merge finished-size aliases into style so synthesizer cues stay in sync.
    style = dict(spec.get('style') or {})
    for key in soft_aliases:
        if key in normalized and key not in style:
            style[key] = normalized[key]
    spec = {**spec, 'style': style}
    if normalized.get('waist', 0) > normalized.get('hip', 1000) and spec.get('category') in ('skirt', 'pants', 'shorts'):
        raise ValidationError('Hip should be at least waist for this construction. Re-check measurements.')
    return dict(
        project='generate', level=level, units='in', paper=paper,
        fabric_width=fabric_width, name=name.strip(),
        measurements=normalized, options={}, spec=spec,
    )


def validate_request(raw: dict) -> dict:
    """Allowlist and normalize a request. Returns lengths in inches.

    Catalog bounds are applied after unit conversion. Unknown keys and bools in
    numeric fields are errors, so draft keywords cannot override internals.
    """
    raw = _mapping(raw, 'Request')
    allowed = {'project', 'level', 'units', 'paper', 'fabric_width', 'name', 'measurements', 'options', 'spec'}
    if set(raw) - allowed:
        raise ValidationError('Unknown request fields are not supported.')
    project_id = raw.get('project')
    if not isinstance(project_id, str) or project_id not in PROJECT_BY_ID:
        raise ValidationError('Choose a supported project or the generative engine.')
    units = raw.get('units', 'in')
    if units not in ('in', 'cm'):
        raise ValidationError('Units must be in or cm.')
    paper = raw.get('paper', 'letter')
    if paper not in ('letter', 'a4'):
        raise ValidationError('Paper must be letter or a4.')
    level = raw.get('level', 4)
    if type(level) is not int or not 1 <= level <= 10:
        raise ValidationError('Instruction level must be an integer from 1 to 10.')
    fabric_width = _number(raw.get('fabric_width', 44), 'Fabric width (inches)', 36, 72)

    if project_id == 'generate':
        return _validate_generate(raw, units, paper, level, fabric_width)

    project = PROJECT_BY_ID[project_id]
    name = raw.get('name', project['name'])
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 80 or not re.fullmatch(r"[A-Za-z0-9 _.,'()\-]+", name):
        raise ValidationError('Title must be 1-80 characters using basic letters, numbers, spaces or . , ( ) - apostrophes.')
    factor = 2.54 if units == 'cm' else 1
    measurements = _mapping(raw.get('measurements', {}), 'Measurements')
    fields = {f['key']: f for f in project['measurements']}
    if set(measurements) - set(fields):
        raise ValidationError('This project received unsupported measurements.')
    normalized = {}
    for key, field in fields.items():
        if key not in measurements:
            if field['required']:
                raise ValidationError(f"Enter {field['label']}.")
            continue
        value = _number(measurements[key], field['label'], field['min'] * factor, field['max'] * factor)
        normalized[key] = round(value / factor, 10)
    options = _mapping(raw.get('options', {}), 'Options')
    definitions = {f['key']: f for f in project['options']}
    if set(options) - set(definitions):
        raise ValidationError('This project received unsupported options.')
    norm_options = {key: field['default'] for key, field in definitions.items()}
    for key, value in options.items():
        field = definitions[key]
        if field['type'] == 'number':
            scale = factor if field.get('length') else 1
            value = _number(value, field['label'], field['min'] * scale, field['max'] * scale)
            norm_options[key] = round(value / scale, 10)
        elif field['type'] == 'boolean':
            if type(value) is not bool:
                raise ValidationError(f"{field['label']} must be true or false.")
            norm_options[key] = value
        else:
            if not isinstance(value, str) or value not in [c['value'] for c in field['choices']]:
                raise ValidationError(f"Choose a supported {field['label'].lower()}.")
            norm_options[key] = value
    if normalized.get('waist', 0) > normalized.get('hip', 1000):
        raise ValidationError('These skirt and pants drafts require hip to be at least waist. Re-check your measurements or use a different drafting method for this body shape.')
    if project_id == 'elastic_pants':
        if normalized['outseam'] < normalized['rise'] + 3:
            raise ValidationError('Side length must be at least rise plus 3 inches (7.62 cm).')
        if 'crotch_length' in normalized and not 2*normalized['rise']+1 <= normalized['crotch_length'] <= 2*normalized['rise']+12:
            raise ValidationError('Crotch length and seated rise disagree. Re-measure both before drafting.')
    if project_id == 'aline_skirt' and normalized['length'] < normalized['hip_depth'] + 4:
        raise ValidationError('A-line skirt length must be at least hip depth plus 4 inches (10.16 cm).')
    return dict(project=project_id, level=level, units='in', paper=paper,
                fabric_width=fabric_width, name=name.strip(), measurements=normalized, options=norm_options)


def _terminate(proc: subprocess.Popen) -> None:
    """Kill the worker and pdftoppm descendants, including after timeout."""
    try:
        os.killpg(proc.pid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def _run_job(req: dict, *, preview: bool = False) -> PatternResult | dict:
    if not preview and shutil.which('pdftoppm') is None:
        raise GenerationError(503, 'PDF verification is unavailable. Install Poppler (pdftoppm) on the server.')
    with tempfile.TemporaryDirectory(prefix='pattern-engine-', dir=TMP_DIR) as temp:
        env = os.environ.copy()
        env.update(TMPDIR=temp, TMP=temp, TEMP=temp, PYTHONDONTWRITEBYTECODE='1',
                   OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS='1')
        proc = subprocess.Popen(
            [sys.executable, str(ROOT / 'app' / 'worker.py')] + (['--preview'] if preview else []), cwd=temp, env=env,
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, start_new_session=True,
        )
        try:
            stdout, _stderr = proc.communicate(json.dumps(req), timeout=JOB_TIMEOUT)
        except subprocess.TimeoutExpired:
            _terminate(proc)
            proc.communicate()
            raise GenerationError(504, 'Pattern generation timed out. Try a smaller project or retry when the server is less busy.') from None
        except BaseException:
            _terminate(proc)
            proc.communicate()
            raise
        finally:
            # A failed worker must not leave a renderer running in its scratch dir.
            _terminate(proc)
        try:
            result = json.loads(stdout)
        except (ValueError, TypeError):
            raise GenerationError(500, 'The drafting worker did not finish correctly. No pattern was delivered.') from None
        if proc.returncode != 0 or result.get('ok') is not True:
            status = result.get('status', 500)
            if status not in (422, 500, 503):
                status = 500
            raise GenerationError(status, result.get('detail', 'The pattern did not pass all checks. No PDF was delivered.'))
        if preview:
            payload = result.get('preview')
            if len(stdout) > MAX_PREVIEW or not isinstance(payload, dict) or payload.get('validation') != 'geometry-preview':
                raise GenerationError(500, 'The draft preview was missing or exceeded its size limit.')
            return payload
        output = Path(temp) / 'pattern.pdf'
        if not output.is_file() or output.stat().st_size > MAX_OUTPUT:
            raise GenerationError(500, 'The generated PDF exceeded the supported file size or was missing.')
        data = output.read_bytes()
        if not data.startswith(b'%PDF-'):
            raise GenerationError(500, 'The worker returned an invalid PDF.')
        slug = re.sub('[^a-z0-9]+', '-', req['name'].lower()).strip('-') or 'pattern'
        return PatternResult(data, f"{slug}_level-{req['level']}.pdf", int(result['pages']), result['validation'])


def run_pattern(req: dict) -> PatternResult:
    return _run_job(req)


def run_preview(req: dict) -> dict:
    return _run_job(req, preview=True)


def _no_duplicates(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValidationError('Duplicate JSON fields are not supported.')
        result[key] = value
    return result


def _bad_constant(_value):
    raise ValidationError('NaN and Infinity are not valid numbers.')


app = FastAPI(title='Pattern Engine', version='1.0.0', docs_url=None, redoc_url=None, openapi_url=None)


@app.middleware('http')
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'no-referrer'
    response.headers['X-Frame-Options'] = 'DENY'
    response.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()'
    response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    if request.url.path.startswith('/api/'):
        response.headers['Cache-Control'] = 'no-store'
    return response


@app.get('/api/health')
def health():
    available = shutil.which('pdftoppm') is not None
    return JSONResponse(dict(status='ok' if available else 'unavailable', version='1.0.0', pdf_verifier=available),
                        status_code=200 if available else 503)


@app.get('/api/catalog')
def catalog():
    return CATALOG


async def draft_response(request: Request, *, preview: bool = False):
    origin = request.headers.get('origin')
    if not origin_allowed(request, origin):
        raise HTTPException(403, 'Open Pattern Engine at its own site address to generate a pattern.')
    if not origin and request.headers.get('sec-fetch-site') == 'cross-site':
        raise HTTPException(403, 'Cross-site pattern requests are not allowed.')
    if request.headers.get('content-type', '').split(';')[0].strip().lower() != 'application/json':
        raise HTTPException(415, 'Send the pattern request as application/json.')
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_BODY:
            raise HTTPException(413, 'Pattern requests must be 16 KiB or smaller.')
        body.extend(chunk)
    try:
        raw = json.loads(body, object_pairs_hook=_no_duplicates, parse_constant=_bad_constant)
        req = validate_request(raw)
    except (ValueError, TypeError, UnicodeError, OverflowError, RecursionError) as exc:
        message = str(exc) if isinstance(exc, ValidationError) else 'Request must contain a valid JSON object.'
        raise HTTPException(422, message) from None
    if not GATE.acquire(blocking=False):
        raise HTTPException(429, 'The pattern engine is busy. Please try again in a moment.', headers={'Retry-After': '3'})
    try:
        result = await anyio.to_thread.run_sync(run_preview if preview else run_pattern, req)
    except GenerationError as exc:
        raise HTTPException(exc.status, exc.detail) from None
    finally:
        GATE.release()
    if preview:
        return JSONResponse(result)
    return Response(result.data, media_type='application/pdf', headers={
        'Content-Disposition': f'attachment; filename="{result.filename}"',
        'X-Pattern-Pages': str(result.pages), 'X-Pattern-Validation': result.validation,
    })


@app.post('/api/pattern')
async def pattern(request: Request):
    return await draft_response(request)


@app.post('/api/preview')
async def preview(request: Request):
    return await draft_response(request, preview=True)


app.mount('/', StaticFiles(directory=str(ROOT / 'web'), html=True), name='web')
