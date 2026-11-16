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
from contextlib import redirect_stdout
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import drafts
import instructions
import measure
from patternkit import make

NOT_LENGTHS = {"fullness", "level"}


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

    level = int(req.get("level", 4))
    units = req.get("units", "in")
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

    try:
        d = getattr(drafts, proj)(level=level, **kw, **opts)
    except ValueError as e:
        messages.append(f"CANNOT DRAFT: {e}")
        return {"ok": False, "code": 2, "pdf_path": None, "filename": None, "messages": messages}

    name = req.get("name") or proj.replace("_", " ").title()
    meta = instructions.BUILDERS[proj](d, level, name)
    os.makedirs(out_dir, exist_ok=True)
    filename = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") + f"_level-{level}.pdf"
    pdf_path = os.path.join(out_dir, filename)

    buf = io.StringIO()
    with redirect_stdout(buf):
        ok = make(
            d,
            meta,
            pdf_path,
            paper=req.get("paper", "letter"),
            fabric_width=req.get("fabric_width", 44),
        )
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
