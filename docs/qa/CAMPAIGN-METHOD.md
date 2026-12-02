# Reproducing the drafting campaign

This isolated engineering fixture exercises the geometry and print engines with networking disabled. The user-facing studio requires the website and a verified account session.

The 50 fixed briefs span six categories and 31 construction families. Bodies A and B have independent measurements. Lengths are in millimetres and shoulder slope is in degrees. Each of the first 18 briefs is drafted twice, once per body. Each phase runs 68 cases. The report identifies every repeated construction by its ID. Some rows are variants of one design, such as three circle ratios or three tote configurations.

## Run

Use Node 22.12 or newer, Python 3.11 or newer, and local Chromium. Install dependencies before disconnecting. Playwright uses the browser at `CHROMIUM_PATH`, the system Chromium or Chrome executable, or its already-installed Chromium distribution. Each case runs in a new Chromium context with network offline. The harness supplies the empty loopback page from memory to keep the browser's secure-context APIs available. No HTTP server or online PDF service is required.

```sh
npm ci
python3 -m pip install -r scripts/requirements-campaign.txt
git worktree add --detach ../pe-before f0c3b8c71f8a9149797be3db1b2f3c087f34a818
(cd ../pe-before && npm ci)
npm run campaign -- --phase before --source ../pe-before
npm run campaign -- --strict
python3 scripts/score-campaign.py artifacts/campaign --strict
npm run campaign -- --summarize --skip-sweep --reuse-measurements --strict
python3 scripts/campaign-package.py --output artifacts/campaign --archive artifacts/pattern-engine-quality.zip
```

Set `--output` to select another artifact directory, and `--reports` to retain derived JSON outside `docs/qa`. To refresh one design, pass `--only C01` and `--skip-sweep`. For a guide-layout-only change, `--tech-packs-only` reopens the saved editable projects, rechecks export eligibility, and replaces the tech-pack PDFs. To remeasure existing files and rebuild the reports, pass `--summarize --skip-sweep`. With `--reuse-measurements`, a result is reusable only if the inspector, PDF, SVG and project still match the saved SHA-256. `--sweep-only` runs the parameter trials independently. `--strict` exits unsuccessfully if the complete set has a non-passing brief or sweep trial. It otherwise writes the evidence for reviewing incomplete and experimental constructions.

## What runs

The harness calls the same confirmed-spec drafter, guide rewriter, assembly illustration, standalone SVG and PDF generators as the studio. It serializes the editable project in the studio's JSON format and captures the actual jsPDF downloads for both tiled Letter and tech-pack PDF. Every print uses one independently drafted size, with its cut allowance visible. When record-level checks block an export, the case retains the project, brief, failed checks and export errors. A construction absent from a revision retains its brief and error.

For each successful draft the harness records piece inventory, cut quantity, grainline and marks, physical dimensions, sewing-step use, fabric estimate, available seam lengths and the result of changing between skill levels 1, 4, 7 and 10. It measures the instruction word counts and compares the serialized geometry. Different garment body profiles must also produce different contour fingerprints. The current construction checker contributes each recorded named check, its size, actual and expected measurements, and uncovered edges. The pre-change engine had no exhaustive graph checker. It receives no graph-verification credit.

The independent Python inspector reads the downloaded PDF. It rasterizes the cover, measures the 100 mm and 101.6 mm calibration squares to a 0.25 mm tolerance, identifies actual drawing strokes within printed registration frames, reconstructs their sheet positions and measures the resulting vector and raster cut extents to 0.5 mm per piece. A downloadable PDF alone receives no print pass. A complete brief must pass for both bodies when two are required. Reference-comparison scoring and physical sew tests are separate evidence.

The sweep uses 80 deterministic stratified parameter sets for each of the 31 fixture families plus tracksuit and custom joined panels, for 2,640 cases per revision. It varies applicable body dimensions, finished dimensions, allowance, fabric width and selected construction controls. Two inputs per generated family are drafted again and compared by contour fingerprint. The aggregate JSON lists all per-family ranges, repeat counts, failure frequencies, representative full input specs and their indices. It also records SHA-256 fingerprints of the full ordered input stream per family. The per-family sample status string uses one character per index from 0 to 79 (P passed, F failed, R unresolved, U unverified). A rejected input remains in the results.

## Source snapshots and tooling

The evidence run used Node 24.22.3, Chromium 156.0.8078.79, Playwright 1.62.0, PyMuPDF 1.26.6, svgpathtools 1.8.0, Pillow 13.0.0, NumPy 2.3.5 and SciPy 1.17.0. Each drawing was drafted from its confirmed measurements. Replays preserved the input order and SHA-256 fingerprints when a source change concerned a particular construction. The effective input count remains 2,640 per phase.

`campaign-snapshots.json` records the source used by each final draft, Letter packet, technical guide and construction family. It also identifies the final full-map guide renderer. The source-tree digest covers sorted paths and SHA-256 digests beneath `src/`. The imported archive drafting wrapper, catalog, shark plugin and npm lockfile have separate fingerprints. The Hi shark was redrafted and swept against the corrected upstream wrapper. Its special fin and cutlist hook is used only by that catalog design. The final jacket packets and sweep include the corrected side-panel grain, collar-copy identification, join directions and dart markings. Reopening the remaining saved projects for the guide-only layout change also recomputed their four skill-level word counts and confirmed whether the selected wording changed.

## Evidence files

- `campaign-briefs.json` and `campaign-bodies.json` contain the fixed inputs.
- `campaign-before.json` and `campaign-after.json` contain one record per brief and per-body results.
- `campaign-results.json` indexes the comparison. `campaign-sweep-before.json` and `campaign-sweep-after.json` contain the two parameter sweeps.
- Generated files are under `artifacts/campaign/{before,after}/C01…C50/`. A second body uses `alternate-size/` inside the same brief. `metrics.json` contains recorded measurements, checks and export errors. `pdf-measurements.json` contains individual measurements of the printed pieces and calibration squares.
- The ZIP includes the generated campaign files, inputs, derived reports and a SHA-256 manifest. It contains no publisher PDFs.
