# Pattern Engine - handoff bundle

A made-to-measure sewing pattern generator. Geometry is calculated from measurements in real inches,
every seam is checked against its partner, and the finished PDF is re-measured before it is delivered.
Built in a Claude chat; this bundle is everything needed to turn it into a standalone app.

## What is in here

| Folder | What it is |
|---|---|
| `engine/scripts/` | The working engine (Python). This is the product. |
| `engine/tests/sweep.py` | Stress test: ~3,800 measurement combinations + fabric layouts. Must end `bad 0`. |
| `engine/examples/make_examples.py` | Three hand-written patterns at instruction levels 1, 4 and 9. |
| `engine/references/` | Domain knowledge: drafting method, design, 10 instruction levels, measuring, materials. |
| `ui/pattern-studio.html` | The form UI prototype (single HTML file, mauve theme). |
| `skills/` | The three Claude skills (source folders and packaged `.skill` files). |
| `sample-patterns/` | Six generated PDFs, all drafted to made-up sample measurements. |

## Run it

    cd engine
    pip install -r requirements.txt        # also needs poppler (pdftoppm) for the PDF re-measure step
    python tests/sweep.py                  # last line must read: cases 3791 bad 0
    python scripts/run_request.py '{"project":"aline_skirt","level":4,"units":"in","measurements":{"waist":30,"hip":40,"hip_depth":8,"length":23},"options":{"lined":true}}' ./out

Exit code 0 = PDF written and every check passed. 1 = a check failed (do not ship that PDF).
2 = bad or missing input; the reason is printed (`ERROR:`, `MISSING:`, `CANNOT DRAFT:`).

## Engine files

- `patternkit.py` - geometry (Edge, Piece, curves), seam/hem allowance offsetting with mirrored hems, notches,
  darts, grainlines, tiled true-scale PDF (7.25 x 10 in tiles that fit both US Letter and A4), test square,
  page map, instruction booklet, cutting-layout planner + fabric yardage, `Report` checks, `make()` (build +
  verify in one call), `verify_pdf()` (rasterises the PDF, re-assembles the tiles, re-measures every piece).
- `drafts.py` - seven parametric designs: `elastic_pants`, `circle_skirt`, `gathered_skirt`, `aline_skirt`,
  `boxy_top`, `tote`, `envelope_pillow`. Each returns pieces, rectangles to cut, a Report, and facts.
- `instructions.py` - instruction text for each design, scaled by level 1-10, every number taken from the draft.
- `measure.py` - measurement definitions, cm/inch conversion, sanity checks, required measurements per design.
- `run_request.py` - the single entry point: JSON request in, verified PDF out.

## Request format (the contract between UI and engine)

    {
      "project": "elastic_pants | circle_skirt | gathered_skirt | aline_skirt | boxy_top | tote | envelope_pillow",
      "level": 1-10,
      "units": "in" | "cm",
      "paper": "letter" | "a4",
      "fabric_width": 44,                       // always inches
      "name": "optional title",
      "measurements": { "waist": 30, ... },     // keys in measure.FIELDS; required ones in measure.REQUIRED
      "options": { ... }                        // draft keyword arguments, in the request's units
    }

Options per design: pants `ease`, `hem_circ`, `crotch_length`; circle skirt `fullness` ("full"|"half");
gathered skirt `fullness` (1.3-2.0, a ratio), `pockets`; A-line `flare` (0 = pencil), `lined`; top `ease`;
tote `width`, `height`, `depth`, `strap_len`; pillow `insert`.

## The UI file

`ui/pattern-studio.html` already produces exactly this JSON (see `build()` in its script). Two things in it
only work inside Claude and need replacing in a standalone app:

1. **"Send to Claude"** writes the request to Claude's artifact database (`window.claude.use("db")`).
   Replace it with a call to the engine and show/download the returned PDF.
2. **Saving the form** uses that same database, with `localStorage` as the fallback. Keep the `localStorage`
   path or swap in the app's own storage.

The "Something else" (custom / photo) option has no engine behind it - in the chat, Claude handled those by
writing a new draft. In a standalone app either hide it or connect it to the Anthropic API.

## Suggested shape for the app

The engine is Python (reportlab), so the simplest route is to keep it as-is and wrap it:
- Desktop: a small local server (e.g. FastAPI) exposing `POST /pattern` -> runs `run_request` -> returns the PDF,
  with `pattern-studio.html` as the front end, packaged with something like PyInstaller, Tauri or Electron.
- `run_request.main()` currently reads `sys.argv`; refactor its body into a function that takes a dict and
  returns `(ok, pdf_path, messages)` so the server can call it directly.
- `verify_pdf` shells out to `pdftoppm`. Bundle poppler, or swap in a pure-Python rasteriser (e.g. pypdfium2).
  Do not drop the verification step - it is the guarantee the PDF prints at true size.

## Rules to keep when extending it

- Draft the seam line; let `Piece.cutline()` add allowances. Work in inches.
- Add a `Report` check for every pair of edges that get sewn together and every fit requirement.
- Curves need an inside radius larger than their seam allowance, and edges next to a hem must stay straight
  for the hem depth, or the cut line crosses itself (the build fails on this by design).
- Run `python tests/sweep.py` after any change to `drafts.py`; add new designs to the sweep.
- Instruction level changes wording and labels only, never geometry.

## Honest status

- Verified by code: pieces fit each other, openings are large enough, finished sizes equal the stated ones,
  the PDF prints at true scale, across thousands of measurement combinations.
- NOT verified: nothing has been sewn. Fit on a real body is unproven; the instruction text has not been
  followed by a real sewist. Garments should be tested in cheap fabric first.
- Only the seven designs above are built. Knits, set-in sleeves, collars, trousers with a fly, and tailoring
  are not.
