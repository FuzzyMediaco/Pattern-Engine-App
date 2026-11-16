# Backend, geometry, and PDF validation

Run date: 2026-11-16. These checks establish computational behavior for the tested inputs, not fit on a real body or successful sewing. No physical sew testing or physical printer calibration was performed.

## Results

- Original broad geometry sweep: **3,791 cases, 0 bad**, plus **28 cutting-layout cases**. Exact output: `validation-sweep.txt`. The sweep is inherited from the supplied engine and remains available under `engine/tests/sweep.py`.
- Final combined regression and integration suite after original-Miette integration and the new preview API: **44 tests passed, no skips**, in **89.136 seconds**. This includes all 14 real PDF builds and 24 successful real geometry previews. Exact final output: `validation-final.txt`. Earlier focused run logs are retained as supporting evidence.
- Real API PDF integration: **14 successful PDF responses**, comprising all seven draft types on US Letter using inches and A4 using centimeters. The real worker performs geometry and raster scale verification before returning tiled drafts; rectangle-only pillows provide measured cutting plans. Final output with page counts and byte sizes: `validation-final.txt`; the earlier focused run is `validation-pdf-integration.txt`.
- Geometry previews: **21 real comparison cases** across all seven drafts (inches/level 1, centimeters/level 1, inches/level 9), plus **3 successful targeted previews**. Returned seam/cut coordinates and grainlines match the deterministic draft; units and instruction level leave geometry unchanged while instruction detail varies. An impossible fabric layout correctly returns 422. The preview works with Poppler removed from PATH, while PDF generation correctly returns 503. Preview status remains `geometry-preview`, never print-scale validation. See `validation-final.txt` and the earlier focused `validation-preview.txt`.
- Source provenance: the original Miette HTML remains **96,885 bytes**, SHA-256 `e18744188553d3c8501645d43c8e0c0c94fb5752070ca7920fab6a3069868829`; the original Pattern Engine ZIP remains **709,563 bytes**, SHA-256 `a606203f80df172760f533dccdde3cd114b590a798d642e15af0d27e53937591`. Four provenance tests check these identities, archive integrity, required source files, and referenced local runtime assets.
- Baseline A4 tote: 4.000-inch scale square on both axes; rendered body width/height 18.999 inches versus 19.000 inches drafted. The original verifier's tolerance is 0.02 inch for the square and 0.03 inch for piece extents. Exact log: `validation-baseline-pdf.txt`.
- Visual PDF review: A4 tote booklet pages 1–3 and print-check/page-map page 4 rendered and inspected, including an independent render with system Poppler. Cutting diagram, instructions, checks, page map, and test square were readable with no clipping found. The backend agent also visually reviewed a generated 80-character-title tote cover and tile page after the header fix and confirmed no header overlap. Render images were temporary QA material and are not included as deliverables.

## What the regression tests cover

- Long titles are fitted to repeated tile headers, preserving at least a 16-point gap from tile identifiers on both paper sizes; the full title remains unchanged for the cover. This is checked against actual PDF canvas text and coordinates.
- All seven default drafts have passing seam reports and noncrossing seam/cut outlines; changing instruction levels from 1 through 10 leaves cut geometry unchanged.
- Real tote options alter the documented finished dimensions, and the pillow cutting plan has the expected front/back pieces.
- Every exposed numeric measurement and option rejects out-of-range values, nonfinite numbers, booleans, strings, nulls, and inappropriate containers.
- Required measurements cannot be omitted; no sample body measurements are filled implicitly. Omitted options use the defaults displayed by the catalog.
- Inch and centimeter requests normalize to the same dimensions, without converting ratios or fabric width (fabric width is explicitly inches).
- Unsupported projects, papers, units, options, and keys are rejected. Titles reject ReportLab markup, controls, and excessive length.
- Coupled safety restrictions reject waist greater than hip for the implemented lower-body drafts, A-line lengths too short for hip depth, and impossible short pants.
- Invalid/deep JSON, duplicate keys, nonfinite JSON constants, oversized requests, wrong content type, and cross-site requests are blocked before starting a worker.
- Saturated generation returns 429; geometry errors and timeouts never return PDF content and release the capacity slot.
- Mocked worker lifecycle cases exercise successful output, failed checks, malformed output, missing Poppler, timeout process-group termination, reaping, and cleanup of nested renderer files.
- Each of the 14 real PDF builds verifies HTTP response type/disposition, PDF syntax, every page's physical size, expected print-check content, and removal of all nested request scratch files after the response.
- Preview requests share strict input, origin, content-type, size, and capacity controls. Preview failures release capacity; geometry and step responses are plain text/data. Pillow and pocketless gathered-skirt previews return only actual cutting rectangles, with no invented paper pieces.

## Reproduce

Install `requirements.txt` and `requirements-dev.txt`, plus Poppler, then run from the repository root:

```sh
python -m unittest discover -s tests -v
PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
python engine/tests/sweep.py
```

The final combined suite, including real PDF and preview integration, completed in 89.136 seconds on the build computer while the geometry sweep ran separately; runtime depends on CPU and available memory. The default suite skips only the PDF integration test: real preview workers still run.

Observed test environment: Python 3.12, FastAPI 0.141.1, Starlette 1.6.0, httpx 0.28.1, Uvicorn 0.52.1, ReportLab 4.4.9, pypdf 6.21.4, Pillow 13.0.0, NumPy 2.3.5. Starlette emits a deprecation notice for its httpx-based TestClient; tests passed. This notice is about the development test adapter, not app runtime.

## Limits

- These results cover the listed cases; they are not a mathematical proof of every parameter combination.
- The existing raster check measures the scale square and piece extents, not every local curve or seam after rendering.
- Garment fit, fabric drape, instruction clarity in hands-on use, real printer settings, and actual sewing remain unvalidated. Print the check page at 100%, measure it with a ruler, and sew a test garment before using final fabric.
- Rectangle-only projects require measuring and marking fabric; they intentionally have no tiled pattern or print-scale page.
- Deployment infrastructure and external authentication were not exercised by this suite. Browser/UI QA is documented separately.

## Frontend checks

The final frontend has **45 passing browser-independent logic checks**: **15 core checks** (`validation-frontend.txt`), **8 backup-restoration checks** (`validation-paste-backup.txt`), and **22 original-Miette integration checks** (`validation-miette-frontend.txt`). These cover input/import validation, unit conversions, supported recommendations, safe illustrations, atomic backup merges, duplicate handling, UTF-8 backup size limits, original experience labels, color-only styling, solid surfaces, old/new backup compatibility, save/update/copy behavior, clearing stale preview/PDF state, and keeping backward navigation consistent when browser Back is followed by the in-app Back button.

The preview checks exercise actual asynchronous UI logic: duplicate work is suppressed, changed drafts discard in-flight results, failures remain errors, incomplete or incorrectly labeled responses are withheld, and piece/instruction text is escaped. UI color, notes, and photos never enter the engine request. Two defects found during this review were fixed and regression-tested: non-string colors could coerce to an allowed enum key, and a partial nested preview response could pass the initial check then fail during tab rendering.

Reproduce the frontend checks from the repository root:

```sh
node tests/frontend.test.cjs
node tests/paste-backup.test.cjs
node tests/miette-integration.test.cjs
```

The observed browser comparison and interactions, and any remaining native-file-picker limitation, are recorded separately in `UI-QA.md`. These logic checks do not substitute for browser or physical sewing QA.

## Final source bundle verification

After the final source ZIP is built, run:

```sh
python tests/verify_bundle.py ../Pattern-Engine-Miette-source.zip
```

The verifier checks every manifest checksum against ZIP content and current source files, both originals' exact byte identities, required runtime assets, archive integrity, and exclusions for dependencies, caches, environment credential files, and symlinks. Keep the verifier output outside the ZIP so its checksum does not create a self-reference. A package verification result must correspond to the final ZIP, not an earlier build.
