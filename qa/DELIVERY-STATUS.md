# Delivery contents and verification

The combined application is at the repository root. Both original artifacts are preserved unchanged:

| Original | Bytes | SHA-256 |
| --- | ---: | --- |
| `archive/pattern-engine-original.zip` | 709,563 | `a606203f80df172760f533dccdde3cd114b590a798d642e15af0d27e53937591` |
| `archive/Miette_Mobile_Preview.html` | 96,885 | `e18744188553d3c8501645d43c8e0c0c94fb5752070ca7920fab6a3069868829` |

Miette's actual original arrived through a new owner-authorized attachment. The earlier scoped item was not accessed. The recovered specification remains an unchanged historical record, including the earlier missing-file situation; `docs/PROVENANCE.md` records the later receipt and verification.

The app combines the Miette mobile studio experience with seven deterministic drafts, real computed draft/instruction previews, and checked Letter/A4 PDF generation. Source, setup instructions, automated tests, QA evidence, Docker configuration, and a reproducible package script are included. `docs/MIETTE-COMPARISON.md` distinguishes inspected original behavior from the combined implementation.

## GitHub and Library delivery

The requested private repository [`FuzzyMediaco/Pattern-Engine`](https://github.com/FuzzyMediaco/Pattern-Engine) exists. The initial authentication/repository-creation blocker was resolved through an authorized account, and the initial remote source was verified. The exact final verified remote commit and saved Library file identifier are reported in the delivery reply, rather than embedded in files whose own commit and archive hashes would then change.

The distributable is `Pattern-Engine-Miette-source.zip`, containing a top-level `Pattern-Engine/` directory and a per-file `SOURCE-MANIFEST.json`. Run `python scripts/package.py`, then `python tests/verify_bundle.py ../Pattern-Engine-Miette-source.zip` after the final source edits. Final archive verification evidence belongs outside the archive so recording it does not change its own source manifest.

## Verification evidence

- `qa/validation-report.md` records the executed automated tests and exact counts, including geometry, real preview workers, real PDF generation, frontend logic, original-file identity, and relevant limits.
- `qa/validation-final.txt` contains the combined Python regression/integration output; frontend and sweep logs are alongside it.
- `qa/UI-QA.md` records observed browser workflows and any remaining browser-harness limits. Earlier and later UI checks must be read with their tested revision and scope.
- `docs/QA.md` supplies repeatable release checks, including checks that still require the deployment target or physical equipment.

## Deployment and capability limits

No public deployment was requested or performed. A loopback-only server was used for browser QA. Docker image execution and production reverse-proxy configuration still require verification on the chosen deployment host.

The app does not provide AI vision, unrestricted AI-generated sewing patterns, A0/general SVG export, accounts, or cloud project synchronization. Screen schematics are geometry previews, not cutting templates; they omit notches, darts and fold markings that belong in the PDF. Drafts have not been physically sewn or fit-tested, and no physical printer calibration is claimed. Native photo and JSON-file selection limits are recorded in `qa/UI-QA.md` rather than represented as successful tests.
