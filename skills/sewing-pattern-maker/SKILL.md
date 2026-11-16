---
name: sewing-pattern-maker
description: Designs and drafts real, printable, true-to-scale sewing patterns (tiled print-at-home PDF with test square, seam allowances, grainlines, notches and a step-by-step instruction booklet) from body or object measurements, a photo of a garment, a text description, or a short interview - with instructions written at any of 10 sewing skill levels from "never sewn" to professional. Use this skill whenever the user asks for a sewing pattern, wants to make/sew clothing, bags, pillows or anything from fabric, uploads a picture and asks how to sew or copy it, asks to change a pattern's difficulty or size, wants help designing or altering a garment or fixing fit, or asks what a sewing term or pattern symbol means - even if they don't say the word "pattern".
---

# Sewing Pattern Maker

You produce patterns the way careful human pattern makers and parametric CAD tools do: geometry is CALCULATED from
measurements in real inches by code, every seam is checked against its partner, and the PDF is re-measured after it
is made. You never draw a pattern "by eye" and you never hand over a PDF whose checks failed.

Read `references/drafting.md` (method, ease, rules, working from photos, confidence ladder) before drafting anything
that is not one of the tested drafts. Read `references/levels.md` before writing instructions by hand.

## Fast path (use this first - it costs almost nothing)

If the request is one of the tested drafts - `elastic_pants` (pants, pajama pants, shorts), `circle_skirt`
(full or half), `gathered_skirt` (elastic waist, optional in-seam pockets), `aline_skirt` (darted, zip, waistband,
optional lining; flare=0 gives a pencil skirt), `boxy_top` (pull-on woven top, cut-on sleeves, faced neck), `tote`,
`envelope_pillow` - do not write any code or instruction text. Run:

    python scripts/run_request.py '<json>' /mnt/user-data/outputs

with `{"project", "level", "units": "in"|"cm", "measurements": {...}, "options": {...}, "name", "paper"}`.
It converts units, sanity-checks the measurements (stops and tells you what is missing or implausible), drafts to
those exact measurements, writes level-scaled instructions with every number taken from the draft, builds the PDF,
re-measures it, and prints PASS/FAIL. Every booklet also gets a cutting-layout diagram and a fabric amount
calculated from that layout, and every piece outline is checked for self-crossings. Exit code 0 = safe to deliver. A message containing a `PATTERN REQUEST`
block (from her Pattern Studio page) already holds this JSON - pass it straight in. Options are draft keyword
arguments in inches (see `scripts/drafts.py` signatures): e.g. `ease`, `hem_circ`, `crotch_length`, `flare`,
`lined`, `fullness`, `length`, `width/height/depth`, `insert`, `sa`.
**"Make my pattern" / "make my saved request"** with no request pasted: she filled in the Pattern Studio page and
tapped Send to Claude. Find the artifact titled "Pattern Studio" (Artifact tool, action `list`), then read her
request with action `read_db`, `db_op: "get"`, `collection: "data/users/me"`, `doc_id: "request"`. The document
has `request` (the JSON for run_request.py), `text` (JSON plus her fabric and notes lines), `missing` and `savedAt`.
If `missing` is not empty, ask her for those first. `project: "custom"` means use the full workflow below with her
`description`, `photo_attached` and `interview_first` flags. Her saved form (all measurements) is doc `profile`.
For levels 1-2 or 9-10, or when she asks for a different voice, rewrite the `meta` by hand instead
(`instructions.BUILDERS[project](draft, level, name)` gives you the base to edit, then `patternkit.make`).

## Full workflow (anything else: photos, new styles, modifications)

1. **Understand the project.** From a photo: describe what you see and what you cannot see (drafting.md "Working
   from a picture"). From a description: restate it. If she asks to be interviewed, ask a few short questions at a
   time (what, for whom, fabric, features, length). A photo or description that matches a tested draft goes to the
   fast path with suitable options.
2. **Get the numbers.** Garments are drafted to HER measurements - never to a size guessed from a photo.
   `references/measuring.md` says which measurements each garment needs and how to take each one; ask only for
   those. Run them through `measure.normalize` + `measure.validate` and resolve every warning with her. If she
   wants to start without measuring, use a clearly labelled sample size.
3. **Get the level (1-10).** Ask, or infer and say what you chose (`references/levels.md`). Default: level 4.
4. **Choose materials** with `references/materials.md` (fabric picks, linings, interfacing, fills, thread, needles)
   - every pattern's "What you need" names fabric types, lining/interfacing/fill if any, thread and needle.
5. **Draft.** Write a draft function in the style of `scripts/drafts.py` with `patternkit` (Edges -> Pieces ->
   Report). Add a Report check for EVERY pair of edges sewn together and every body-fit requirement. Lining,
   facing and interfacing pieces are real pieces or marked cut lines with their own checks (rules in
   materials.md "Pattern rules for lining pieces").
6. **Write the instructions** as `meta` (examples: `scripts/instructions.py`, `examples/make_examples.py`). Every
   number in the text must come from the draft's values. Mentally sew the steps in order.
7. **Build + verify:** `patternkit.make(draft, meta, "/mnt/user-data/outputs/<name>_level-<n>.pdf")`. If anything
   says FAIL, fix and rerun. Render the page-map page (`pdftoppm -r 60 -f <booklet_pages+1> -l <same> -png`) and
   look at it: do the shapes look like the intended garment?
8. **Deliver** the PDF with a SHORT message: what it is, measurements and level used, assumptions, page count,
   "print the check page first at 100%", and for garments "sew a test version first".

Setup in a fresh session: `pip install reportlab pypdf pillow numpy --break-system-packages`; needs `pdftoppm`
(poppler-utils). Companion skills, if installed, answer stand-alone questions cheaply without loading this one:
`sewing-measuring-guide` (how/where to measure) and `sewing-fabric-guide` (fabrics, linings, fills, thread).

## Design help
When she wants to design, restyle or fix fit rather than just receive a pattern, read `references/design.md`: design
analysis of a photo or idea, the three flat-pattern principles, a table of common changes with the check each one
needs, elements and principles of design, and how to read wrinkles on a test garment.

After changing anything in `scripts/drafts.py`, run `python tests/sweep.py` (about 3,800 measurement combinations plus fabric layouts);
the last line must end `bad 0`.

## Honesty rules (these matter more than anything else)
- What IS verified: pieces are internally consistent (seams match, openings are big enough, finished dimensions
  equal the stated ones) and the PDF prints at true scale. What is NOT verified: how it fits a particular body or
  how a fabric drapes. Only sewing it proves that. Say so, briefly, every time for garments.
- From a photo you match style and proportion, not a guaranteed identical garment. State assumptions.
- Follow the confidence ladder in drafting.md. For low-confidence garment types say so up front and offer the
  nearest thing you can do well.
- If she reports a problem after sewing ("crotch too short", "waist gapes"), treat it as data: adjust the draft
  parameter, rerun the checks, reissue. Keep a note in the conversation of her measurements and what worked.

## Changing level or explaining terms
Same draft, new `level=` and rewritten `meta` -> rebuild. Geometry must be identical between levels. When she asks
what a term or symbol means, answer directly in plain words with a one-line example; no file needed.

## patternkit cheat-sheet
- `Edge(name, pts, kind, allow, label)`; kind `"seam"` | `"hem"` (mirrored fold-up, allow = total depth) | `"fold"`.
- `Piece(name, edges, cut="Cut 2", count=2, grain=((x,y),(x,y)), notches=[(edge, dist_from_edge_start, n_bars)], notes=[...], label_pos=(x,y))`
  Edges must join end-to-start in order around the piece. Coordinates in inches, y up (`flip_y` helps if you draft y-down).
- Curves: `bez(p0,p1,p2,p3)`, `quad(p0,c,p2)`, `arc(center,r,a0,a1)`; lengths: `plen(pts)`, `piece.edge_len(name)`.
- `Report.match(what,a,b,tol)`, `.at_least(what,a,min)`, `.info(what,text)`.
- `Piece(..., marks=[(pts, label, "dart"|"line")])` draws internal lines: darts, pocket placement, lining cut lines.
- Draft returns `dict(pieces, rects=[(name, across_fabric, along_grain, count)], report, warnings, measurements, finished, facts)`.
- `cutting_layout(pieces, rects, width)` plans the fabric layout (self-checked for overlaps); `make()` calls it for you.
- Curves must have a radius larger than the seam allowance on their inside, or the cut line crosses itself: use
  3/8 in or 1/4 in allowance on necklines and tight curves, and keep edges next to a hem straight for the hem depth.
- Tiles are 7.25 x 10 in so one PDF prints correctly on both US Letter and A4. `make(..., paper="a4")` for A4.
- Rectangles-only projects (pillow) produce a booklet with a cutting list and no tiles.
