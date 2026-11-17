# Pattern Engine

A generative sewing-pattern studio. Give it a photo, quiz answers, measurements, and a skill level — it **synthesizes a brand-new, checked pattern** (not a fixed draft from a library). Classic parametric drafts remain available as a secondary path.

Monochrome light-purple / white UI. Local silhouette vision in the browser (no LLM). Print-at-home PDFs with geometry and scale checks.

The PDFs have computational geometry and scale checks. No pattern has been physically sewn and fit-tested. Make a test garment in inexpensive fabric before cutting your final material.

## Start locally

Requires Python 3.12 and Poppler (`pdftoppm`). On Debian or Ubuntu:

```sh
sudo apt-get update
sudo apt-get install -y python3-venv poppler-utils
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8743 --workers 1
```

Open <http://127.0.0.1:8743>. On a phone (HTTPS live site), use **Add to Home Screen** / **Install app** to install Pattern Engine as a PWA.

On macOS, install Poppler with `brew install poppler`. On Windows, use WSL2 or Docker.

```sh
docker compose up --build
```

## What it does

- **Generative custom patterns:** a `DesignIntent` brief (from quiz, photo, or manual cues) + body measurements + skill level → freshly composed pattern pieces, fabric plan, and instructions.
- **Categories:** skirts, pants/shorts, tops, dresses, robes, bags, pillows, blankets, soft toys (softie / octopus / plush), scarves, and more construction strategies — algorithms, not SKUs.
- **Local photo brief:** silhouette vision runs in your browser only. Images are never uploaded for vision or sent to an LLM.
- **Skill-scaled instructions:** level 1–10 changes explanation depth, never geometry.
- **Classic drafts (optional):** the original seven parametric projects stay in the catalog for comparison.
- **My Studio:** browser-local project save / JSON backup.

## Print a pattern

1. Start from the quiz, a reference photo, or generative workspace cues.
2. Enter measurements (or labeled sample values), paper size, and fabric width.
3. Generate the PDF. The server drafts in an isolated temp workspace, checks geometry, and verifies print scale before responding.
4. Print the check page at **100% / Actual size**. Measure the test square before the remaining tiles.
5. Sew a muslin / test version before cutting final fabric.

## Tests

```sh
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests -v
PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
node tests/frontend.test.cjs .
node tests/paste-backup.test.cjs .
```

## Source layout

| Path | Purpose |
| --- | --- |
| `web/` | Studio UI (no build step, no CDN) |
| `app/` | FastAPI API, catalog, isolated generation worker |
| `engine/scripts/universal/` | Generative synthesizer, schema, compile, instructions |
| `engine/scripts/` | Classic drafts + patternkit primitives |
| `tests/` | API, engine, frontend regression tests |
| `docs/` | Architecture, deployment, security notes |
| `archive/` | Preserved original bundles |
