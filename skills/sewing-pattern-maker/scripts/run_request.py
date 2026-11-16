#!/usr/bin/env python3
"""One-shot pattern builder for the tested drafts.

CLI:
  python run_request.py request.json [output_dir]
  python run_request.py '{"project":"aline_skirt",...}' [output_dir]

Library:
  process_request(req: dict, out_dir: str) -> dict
    Returns {ok, code, pdf_path, messages, filename} where code is 0/1/2.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys
import uuid
from contextlib import redirect_stdout
from typing import Any
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import drafts
import instructions
import measure
from patternkit import make

NOT_LENGTHS = {"fullness", "level", "lined", "pockets"}
ALLOWED_PAPER = {"letter", "a4"}
ALLOWED_UNITS = {"in", "cm"}
NAME_RE = re.compile(r"[^a-zA-Z0-9 _.'\-]+")
MAX_NAME_LEN = 80

# Per-project option whitelist with numeric bounds (inches after unit conversion).
# Unknown keys are rejected. Bool/enum keys use a set of allowed values.
OPTION_SPECS: dict[str, dict[str, Any]] = {
    "tote": {
        "width": (4.0, 36.0),
        "height": (4.0, 36.0),
        "depth": (0.5, 16.0),
        "strap_len": (8.0, 48.0),
        "strap_w": (0.5, 3.0),
        "sa": (0.25, 1.0),
        "top_hem": (0.5, 3.0),
    },
    "envelope_pillow": {
        "insert": (8.0, 36.0),
        "overlap": (2.0, 10.0),
        "sa": (0.25, 1.0),
        "back_hem": (0.5, 2.5),
    },
    "circle_skirt": {
        "fullness": {"full", "half"},
        "elastic": (0.25, 2.0),
        "sa": (0.25, 1.0),
        "hem": (0.25, 2.0),
        "fabric_width": (36.0, 60.0),
    },
    "elastic_pants": {
        "hem_circ": (10.0, 40.0),
        "ease": (0.0, 12.0),
        "rise_ease": (0.0, 4.0),
        "elastic": (0.25, 2.0),
        "sa": (0.25, 1.0),
        "hem": (0.5, 3.0),
    },
    "aline_skirt": {
        "waist_ease": (0.0, 4.0),
        "hip_ease": (0.0, 6.0),
        "flare": (0.0, 6.0),
        "sa": (0.25, 1.0),
        "cb_sa": (0.25, 1.25),
        "hem": (0.5, 3.0),
        "band": (0.75, 2.5),
        "lined": {True, False},
    },
    "boxy_top": {
        "ease": (2.0, 14.0),
        "sleeve": (2.0, 10.0),
        "front_neck": (2.0, 8.0),
        "back_neck": (0.5, 3.0),
        "sa": (0.25, 1.0),
        "neck_sa": (0.25, 0.75),
        "hem": (0.5, 3.0),
        "sleeve_hem": (0.5, 2.0),
        "facing_w": (1.0, 3.0),
    },
    "gathered_skirt": {
        "fullness": (1.2, 2.2),
        "pockets": {True, False},
        "elastic": (0.25, 2.0),
        "sa": (0.25, 1.0),
        "hem": (0.5, 3.0),
    },
}


def _safe_title(raw: Any, fallback: str) -> str:
    """Strip markup-prone characters from visitor-supplied titles."""
    text = str(raw if raw is not None else fallback).strip() or fallback
    return NAME_RE.sub("", text)[:MAX_NAME_LEN].strip() or fallback


def _sanitize_options(proj: str, opts: dict[str, Any]) -> tuple[dict[str, Any] | None, list[str]]:
    specs = OPTION_SPECS.get(proj, {})
    clean: dict[str, Any] = {}
    errors: list[str] = []
    for key, value in opts.items():
        if key not in specs:
            errors.append(f"ERROR: unknown option '{key}' for {proj}.")
            continue
        spec = specs[key]
        if isinstance(spec, set):
            if value not in spec:
                errors.append(f"ERROR: option '{key}' has an invalid value.")
            else:
                clean[key] = value
            continue
        lo, hi = spec
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            errors.append(f"ERROR: option '{key}' must be a number.")
            continue
        num = float(value)
        if not (lo <= num <= hi):
            errors.append(f"ERROR: option '{key}' must be between {lo:g} and {hi:g} inches.")
            continue
        clean[key] = num
    return (None if errors else clean), errors


def process_request(req: dict[str, Any], out_dir: str) -> dict[str, Any]:
    """Build a verified PDF from a Pattern Studio request dict."""
    messages: list[str] = []
    proj = req.get("project")
    if not proj:
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: missing project"]}
    if proj == "custom":
        return {
            "ok": False,
            "code": 2,
            "pdf_path": None,
            "filename": None,
            "messages": [
                "CANNOT DRAFT: “Something else” needs a custom draft. Pick one of the seven tested designs."
            ],
        }
    if proj not in instructions.BUILDERS:
        return {
            "ok": False,
            "code": 2,
            "pdf_path": None,
            "filename": None,
            "messages": [f"'{proj}' is not a tested draft."],
        }

    try:
        level = int(req.get("level", 4))
    except (TypeError, ValueError):
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: level must be 1-10"]}
    if level < 1 or level > 10:
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: level must be 1-10"]}

    units = req.get("units", "in")
    if units not in ALLOWED_UNITS:
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: units must be in or cm"]}

    paper = req.get("paper", "letter")
    if paper not in ALLOWED_PAPER:
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: paper must be letter or a4"]}

    try:
        fabric_width = float(req.get("fabric_width", 44))
    except (TypeError, ValueError):
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: fabric_width invalid"]}
    if not (36.0 <= fabric_width <= 60.0):
        return {
            "ok": False,
            "code": 2,
            "pdf_path": None,
            "filename": None,
            "messages": ["ERROR: fabric_width must be between 36 and 60 inches"],
        }

    if not isinstance(req.get("measurements", {}), dict):
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: measurements must be an object"]}
    if not isinstance(req.get("options", {}), dict):
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": ["ERROR: options must be an object"]}

    m = measure.normalize(req.get("measurements", {}), units)
    err, warn = measure.validate(m)
    miss = measure.missing(proj, m)
    for w in warn:
        messages.append(f"WARNING: {w}")
    if err or miss:
        for e in err:
            messages.append(f"ERROR: {e}")
        for x in miss:
            messages.append(f"MISSING: {x}")
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": messages}

    keys = measure.REQUIRED[proj] + measure.OPTIONAL.get(proj, [])
    kw = {k: m[k] for k in keys if k in m}
    opts = dict(req.get("options", {}))
    if units == "cm":
        opts = {
            k: (
                v / 2.54
                if isinstance(v, (int, float)) and not isinstance(v, bool) and k not in NOT_LENGTHS
                else v
            )
            for k, v in opts.items()
        }

    clean_opts, opt_errors = _sanitize_options(proj, opts)
    if opt_errors:
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": messages + opt_errors}
    assert clean_opts is not None

    try:
        d = getattr(drafts, proj)(level=level, **kw, **clean_opts)
    except TypeError:
        return {
            "ok": False,
            "code": 2,
            "pdf_path": None,
            "filename": None,
            "messages": messages + ["ERROR: unexpected options for this design."],
        }
    except ValueError as e:
        messages.append(f"CANNOT DRAFT: {e}")
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": messages}

    fallback = proj.replace("_", " ").title()
    name = _safe_title(req.get("name"), fallback)
    meta = instructions.BUILDERS[proj](d, level, name)
    meta["title"] = _safe_title(meta.get("title"), name)

    os.makedirs(out_dir, exist_ok=True)
    slug = re.sub(r"[^a-z0-9]+", "-", fallback.lower()).strip("-") or "pattern"
    filename = f"{slug}_level-{level}_{uuid.uuid4().hex[:10]}.pdf"
    pdf_path = os.path.join(out_dir, filename)

    buf = io.StringIO()
    with redirect_stdout(buf):
        ok = make(d, meta, pdf_path, paper=paper, fabric_width=fabric_width)
    log = buf.getvalue().strip()
    if log:
        messages.extend(log.splitlines())

    return {
        "ok": bool(ok),
        "code": 0 if ok else 1,
        "pdf_path": pdf_path if ok else None,
        "filename": filename if ok else None,
        "messages": messages,
    }


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: run_request.py request.json|JSON [output_dir]", file=sys.stderr)
        return 2
    raw = sys.argv[1]
    req = json.load(open(raw, encoding="utf-8")) if os.path.exists(raw) else json.loads(raw)
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "/tmp/pattern-out"
    result = process_request(req, out_dir)
    for line in result["messages"]:
        print(line)
    return int(result["code"])


if __name__ == "__main__":
    sys.exit(main())
