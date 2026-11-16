# Pattern Engine

A sewing studio with a blush-and-mauve glass interface, seven parametric pattern drafts, and real print-at-home PDF generation. It combines the supplied Pattern Engine drafting engine with the Miette studio experience, now compared against the owner-supplied original HTML.

**Both originals are preserved unchanged in [`archive/`](archive/README.md).** Miette's HTML was initially unavailable in the earlier Library scope; the owner subsequently attached an authorized copy, which was verified and archived. The combined application is a new integration, not a byte-identical restoration. See the [original-to-combined comparison](docs/MIETTE-COMPARISON.md).

The PDFs have computational geometry and scale checks. No pattern in the supplied engine has been physically sewn and fit-tested. Make a test garment in inexpensive fabric before cutting your final material.

## Start locally

Requires Python 3.12 and Poppler (`pdftoppm`). On Debian or Ubuntu:

```sh
sudo apt-get update
sudo apt-get install -y python3-venv poppler-utils
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

Open <http://127.0.0.1:8000>. On macOS, install Poppler with `brew install poppler`; use Python 3.12 for the same virtual-environment commands. On Windows, use WSL2 with the Linux instructions, or Docker.

For Docker:

```sh
docker compose up --build
```

The supplied Compose configuration listens only on `127.0.0.1:8000`. Building or starting it is a local action; no cloud deployment is configured. See [deployment instructions](docs/DEPLOYMENT.md) before exposing the app to the internet.

## What works

- **Seven drafts:** elastic-waist pants, full/half circle skirt, gathered skirt with optional pockets, A-line skirt with optional lining, boxy woven top, tote bag, and envelope pillow.
- **Measurements and options:** inches or centimeters, design-specific fields, bounded values, clear sample measurements, and a fixed inch-based fabric-width field.
- **Instructions:** five friendly experience presets plus the engine's exact 1–10 instruction levels. Skill level changes explanation depth, not draft geometry.
- **Draft preview:** The design, Pattern pieces and Instructions tabs show real computed outlines, rectangle cutting dimensions, construction text and geometry checks. Screen schematics are not to scale and omit some markings; use the generated PDF for cutting.
- **Print workspace:** Letter or A4 PDF, cutting list and fabric layout, instructions, page map and tiled pieces where the design needs them. Envelope pillow covers and gathered skirts without pockets are rectangle-only projects: their booklets use a measured cutting list and have no tile or scale-check page.
- **Creation routes:** an adaptive idea quiz, a local reference-photo board with in-browser garment-type classification (no LLM), supported component choices, and an offline sewing guide.
- **My Studio:** projects stored in the current browser, with JSON export/import and paste-backup restoration for portable backups.

The idea routes select or configure the supported drafts. The photo route classifies garment *type* locally in the browser (silhouette scoring among the seven drafts) and never uploads the image for vision; it does not infer measurements or reverse-engineer construction. Your entered body measurements still drive the fit. The chat guide uses deterministic guidance; it is not connected to an LLM or other AI provider. Unsupported garments and details do not become printable patterns. See the [feature and limitations matrix](docs/FEATURES.md).

## Print a pattern

1. Choose a supported design. Enter your measurements or deliberately select the labeled sample values.
2. Choose instruction detail, paper size, and fabric width. Review the project options.
3. Generate the PDF. The server drafts in an isolated temporary workspace, checks geometry, creates the PDF, and runs the original PDF verification step before releasing it.
4. For a tiled pattern, print the PDF's test-square/check page at **100% / Actual size**. Turn off “Fit to page.” Measure the 4-inch test square with a ruler before printing the remaining tiles. For a rectangle-only project, measure the cutting-list dimensions directly onto fabric; there is no scale-check page.
5. Follow the page map and cutting instructions. A passed digital check does not replace a physical scale check or a sewn test garment.

## Tests

```sh
python -m pip install -r requirements-dev.txt
PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
python engine/tests/sweep.py
node tests/frontend.test.cjs .
node tests/paste-backup.test.cjs .
```

The frontend logic checks use Node.js 18+ and have no npm dependencies. They supplement the browser walkthrough recorded in `qa/UI-QA.md`.

The engine sweep's expected summary is `cases 3791 bad 0`. Keep the PDF integration tests enabled when validating a deployable build: they require Poppler and test the real generation path. Consult [QA instructions](docs/QA.md) and the included `qa/` evidence for the exact checks run on this bundle.

## Source layout

| Path | Purpose |
| --- | --- |
| `web/` | Responsive application UI; no frontend build step or external CDN assets |
| `app/` | FastAPI API, request validation, catalog, isolated generation wrapper |
| `engine/` | Working Python drafting engine, original references, examples, and sweep |
| `tests/` | API and behavior regression tests |
| `docs/` | Deployment, architecture, privacy, feature limits, provenance, QA |
| `qa/` | Build-time verification evidence |
| `archive/` | Unchanged original Pattern Engine ZIP (including original UI and three sewing skills), original Miette HTML, historical recovered specification |
| `scripts/package.py` | Reproducible source ZIP and per-file SHA-256 manifest |

To rebuild the downloadable bundle, run `python scripts/package.py`. It writes `../Pattern-Engine-Miette-source.zip` with a `Pattern-Engine/` root folder and a `SOURCE-MANIFEST.json` of packaged file hashes. See [source-bundle details](docs/DEPLOYMENT.md#source-bundle).

No AI API key, database, or cloud account is required. This repository contains no end-user login system or cloud project synchronization. Measurements are sent to the app server when requesting a computed draft preview or generating a PDF; saved project data stays in browser local storage. Reference images remain in the current browser session. See [security and privacy](docs/SECURITY.md).

The supplied sources did not establish an open-source license. This bundle does not invent one. Keep distribution private until the owner confirms rights and licensing for every original and dependency.
