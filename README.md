# Pattern Studio

Made-to-measure sewing patterns from your measurements. Pick a design, enter numbers, download a true-scale PDF that the engine has already re-checked.

## What it does

- Drafts seven tested designs: pull-on pants, circle skirt, A-line/pencil skirt, gathered skirt, boxy top, tote, pillow cover
- Adds seam/hem allowances, notches, grainlines, tiled print pages, and an instruction booklet (levels 1–10)
- Verifies every seam pairing and re-measures the rendered PDF before download

## Run locally

```bash
python3 -m pip install -r requirements.txt
# optional but preferred for PDF re-measure: install poppler (pdftoppm)
python3 server.py
```

Open [http://127.0.0.1:8765](http://127.0.0.1:8765). Fill the form → **Make my pattern** → PDF downloads.

CLI without the UI:

```bash
cd engine
python3 scripts/run_request.py '{"project":"aline_skirt","level":4,"units":"in","measurements":{"waist":30,"hip":40,"hip_depth":8,"length":23},"options":{"lined":true}}' ./out
```

Exit `0` = PDF written and checks passed. `1` = a check failed. `2` = bad/missing input.

## Layout

| Path | Role |
|---|---|
| `server.py` | FastAPI app: UI + `POST /api/pattern` |
| `static/` | Pattern Studio form |
| `engine/scripts/` | Geometry, drafts, instructions, entry point |
| `engine/tests/sweep.py` | ~3,800 measurement combinations (must end `bad 0`) |
| `sample-patterns/` | Example PDFs |
| `BUNDLE.md` | Original handoff notes from the Claude chat |

Print at **100% / Actual Size**. Check the 4-inch test square before cutting fabric.
