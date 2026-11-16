#!/usr/bin/env python3
"""One-shot pattern builder for the tested drafts. Lowest-effort path: no hand-written code or text.

  python run_request.py request.json [output_dir]
  python run_request.py '{"project":"aline_skirt","level":4,"units":"in","measurements":{"waist":30,"hip":40,"hip_depth":8,"length":23},"options":{"lined":true}}'

request keys: project (elastic_pants | circle_skirt | aline_skirt | tote | envelope_pillow), level 1-10,
units "in"|"cm", measurements {...} (see measure.FIELDS), options {...} (extra draft keyword arguments, in
inches, e.g. ease, hem_circ, flare, fullness, lined, width/height/depth, insert), name, paper "letter"|"a4",
fabric_width. The "PATTERN REQUEST" block produced by the Pattern Studio page contains this JSON.
Exit code 0 = PDF written and every check passed.
"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import drafts, measure, instructions
from patternkit import make

def main():
    raw = sys.argv[1]
    req = json.load(open(raw)) if os.path.exists(raw) else json.loads(raw)
    out_dir = sys.argv[2] if len(sys.argv) > 2 else "/mnt/user-data/outputs"
    proj = req["project"]; level = int(req.get("level", 4))
    if proj not in instructions.BUILDERS:
        print(f"'{proj}' is not a tested draft. Write a custom draft with patternkit (see SKILL.md)."); return 2
    m = measure.normalize(req.get("measurements", {}), req.get("units", "in"))
    err, warn = measure.validate(m)
    miss = measure.missing(proj, m)
    for w in warn: print("WARNING:", w)
    if err or miss:
        for e in err: print("ERROR:", e)
        for x in miss: print("MISSING:", x)
        return 2
    keys = measure.REQUIRED[proj]+measure.OPTIONAL.get(proj, [])
    kw = {k: m[k] for k in keys if k in m}
    opts = dict(req.get("options", {}))
    NOT_LENGTHS = {"fullness", "level"}             # ratios and flags are never unit-converted
    if req.get("units") == "cm":
        opts = {k: (v/2.54 if isinstance(v, (int, float)) and not isinstance(v, bool) and k not in NOT_LENGTHS else v)
                for k, v in opts.items()}
    try:
        d = getattr(drafts, proj)(level=level, **kw, **opts)
    except ValueError as e:
        print("CANNOT DRAFT:", e); return 2
    name = req.get("name") or proj.replace("_", " ").title()
    meta = instructions.BUILDERS[proj](d, level, name)
    os.makedirs(out_dir, exist_ok=True)
    fn = os.path.join(out_dir, re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")+f"_level-{level}.pdf")
    ok = make(d, meta, fn, paper=req.get("paper", "letter"), fabric_width=req.get("fabric_width", 44))
    return 0 if ok else 1

if __name__ == "__main__":
    sys.exit(main())
