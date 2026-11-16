# Setup and deployment

This is a deployable Python service with a static frontend. No service was deployed as part of the handoff. Docker configuration is included, but a container image was not built in the build environment because Docker was unavailable.

## Runtime requirements

- Python 3.12.
- Packages in the root `requirements.txt` (install into a virtual environment).
- Poppler's `pdftoppm` available on `PATH`; PDF verification is required, not an optional shortcut.
- A writable temporary directory with capacity for one generation job and rasterized PDF verification pages.
- A modern browser with JavaScript, local storage, File APIs, and PDF download support.

Run from the repository root:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1
```

Use one application worker. The concurrency gate is per process; multiple workers or replicas each have their own allowance. A reverse proxy or shared queue would be needed to impose a fleet-wide limit.

`GET /api/health` is the health endpoint. The UI and API share an origin. There is no separate frontend build, Node runtime, external stylesheet, or mandatory third-party web service.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PATTERN_MAX_CONCURRENT` | `1` | Maximum simultaneous generation jobs per worker; allowed integer range 1–4 |
| `PATTERN_JOB_TIMEOUT` | `90` | Generation deadline in seconds; allowed integer range 10–180 |
| `PATTERN_ALLOWED_ORIGINS` | unset | Comma-separated additional exact origins (`https://studio.example.com`); requests from the same origin are accepted by default |
| `PATTERN_TMP_DIR` | system temporary directory | Existing writable private absolute directory for isolated job workspaces |

Do not put secrets in source code or committed environment files. No API key is required by this version. Changing the concurrency or deadline should be accompanied by load and resource tests on the deployment machine.

A request body is limited to 16 KiB. Generation preflight limits the pattern layout to 64 grid tiles, a returned PDF is capped at 30 MiB, and preview JSON is capped at 2 MiB. Those bounds protect resources; they do not imply the largest permissible input will fit on every fabric width or pass every geometry check.

## Container

```sh
docker compose up --build
```

The image uses Python 3.12 slim, installs Poppler, and runs as UID/GID 10001. The Compose service drops Linux capabilities, disallows privilege escalation, uses a read-only root filesystem and a 512 MiB temporary filesystem, and sets process, CPU, and memory limits. It binds to `127.0.0.1:8000` on the host.

The container includes only runtime source, not archived originals, test evidence, or development dependencies. Build the container on your own Docker host and run the smoke tests below before release; the handoff's successful Python tests are not a container-build verification.

To stop the local service:

```sh
docker compose down
```

No persistent server volume is needed: generated files are streamed and temporary workspaces are removed. Projects are saved in the browser, so moving to a different hostname/browser does not migrate those projects. Export them first.

## Hosting behind HTTPS

Before public hosting:

1. Put the service behind an HTTPS reverse proxy on the same origin as the frontend. Route both `/` and `/api/` to the application.
2. Add access control if the service is private. This app has no user accounts, login system, or tenant isolation layer.
3. Configure request rate limits and a request-size cap at the proxy as well as in the app. CPU-heavy PDF generation must not be freely abusable.
4. Set the proxy's generation timeout longer than `PATTERN_JOB_TIMEOUT` (for example 120 seconds for the default 90-second limit), without lifting the application deadline.
5. Forward the externally used host and protocol correctly. Set `PATTERN_ALLOWED_ORIGINS` to the exact HTTPS origin if required by your proxy arrangement. Do not add wildcard origins.
6. Run one Uvicorn worker initially. Set CPU/memory and temporary-storage budgets, and confirm cleanup after a timeout.
7. Disable request-body logging and avoid logging measurements or downloaded PDFs. Retain only operational error information needed for support.
8. Confirm the final download through the proxy, the health check, and the physical print-scale test on the user's printer.

Do not expose the raw development server as an unrestricted internet service. Infrastructure access controls and limits are part of a production deployment, not features implemented by the browser app.

## Release smoke tests

```sh
python -m pip install -r requirements-dev.txt
PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
python engine/tests/sweep.py
curl --fail http://127.0.0.1:8000/api/health
```

Open the UI, request an actual draft preview and confirm its geometry-only status, generate a tote and a garment, try both paper formats, and verify that invalid values fail clearly without downloading a PDF. Confirm Studio persists after a reload and exported JSON imports in a separate browser profile. Use the full [QA checklist](QA.md) for a release.

## Private GitHub repository

The requested **private [`FuzzyMediaco/Pattern-Engine`](https://github.com/FuzzyMediaco/Pattern-Engine)** repository now exists. The initial authentication/repository-creation blocker was resolved through an authorized account. Its initial remote `main` content was verified at commit `ab67964025d160417a31def17c5b4024b0c0d42d` against the previous source tree.

The attached original Miette HTML and the combined integration are included in this source bundle. The exact final verified remote commit and Library deliverable identifier are recorded in the delivery reply. `qa/DELIVERY-STATUS.md` describes the packaged contents and evidence without embedding metadata that would change its own commit or archive hash.

For future owner updates, authenticate an authorized GitHub client and work from the existing repository:

```sh
gh auth login
git clone https://github.com/FuzzyMediaco/Pattern-Engine.git
cd Pattern-Engine
git status --short
git remote -v
```

Review and commit intended changes, then push through that authenticated client. Do not run a second repository-creation command or overwrite an unrelated checkout. Before committing, ensure no secrets, environment files, virtual environments, `node_modules`, or generated personal patterns are staged. Both original artifacts belong in `archive/`; the combined app belongs at the root. Keep repository visibility private. Publishing source to GitHub does not deploy the app.

## Source bundle

From the repository root:

```sh
python scripts/package.py
python tests/verify_bundle.py ../Pattern-Engine-Miette-source.zip
```

This creates `../Pattern-Engine-Miette-source.zip`. Inside, the combined application sits at `Pattern-Engine/`, with the unchanged original Pattern Engine ZIP under `archive/`. That original archive includes the original HTML UI and all three sewing skills. The actual owner-attached `archive/Miette_Mobile_Preview.html` is also included unchanged, alongside the historical recovered specification.

`Pattern-Engine/SOURCE-MANIFEST.json` records a SHA-256 hash for every packaged source file (the manifest does not hash itself). The script uses a sorted file list and fixed ZIP timestamps for reproducibility, checks ZIP integrity, and prints the output path, source-file count, byte size, and complete archive SHA-256. The archived original's bytes are retained unchanged inside the outer ZIP.

The packaging allowlist includes application code, frontend assets, engine source, tests, documentation, text QA evidence, packaging scripts, and both original source artifacts. It omits installed dependencies, Git internals, bytecode/caches, symlinks, common environment and credential files, generated PDFs, and browser screenshots. Review source contents before distribution: an extension allowlist cannot detect secrets embedded inside an otherwise legitimate source file.
