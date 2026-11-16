# Verification and release checklist

The automated test files and `qa/` text evidence are the authoritative build-time results. This document describes how to repeat and extend them. It does not turn an unchecked box into a passed test.

## Automated checks

From the repository root with dependencies and Poppler installed:

```sh
python -m pip install -r requirements-dev.txt
PATTERN_FULL_TESTS=1 python -m unittest discover -s tests -v
python engine/tests/sweep.py
node tests/frontend.test.cjs .
node tests/paste-backup.test.cjs .
```

`PATTERN_FULL_TESTS=1` opts into the real PDF integration test. Without it, the default suite deliberately skips only that PDF integration test; real geometry-preview workers still run. The real integration test builds all seven drafts twice: Letter with inches and A4 with centimeters, for 14 generated PDFs. It does not cover all four paper/unit combinations.

The original geometry sweep covers 3,791 cases and should finish with `cases 3791 bad 0`. Preserve it whenever drafting code changes. Real PDF integration checks must exercise the generation subprocess and PDF remeasurement rather than mock away the PDF verifier.

Important regression coverage:

- Every supported draft can generate with suitable values; unsupported project keys fail.
- Inch and centimeter requests describe equivalent geometry; fabric width remains inch-based.
- All instruction levels remain available without changing geometry.
- Missing, non-finite, boolean-as-number, out-of-range, malformed and unexpected input fails before expensive generation.
- Titles and imported text cannot inject markup or change output paths.
- Oversized bodies, tile/output limits, busy workers, timeouts and unavailable dependencies fail clearly.
- Failed geometry/PDF checks never produce a successful PDF response.
- The preview API returns actual draft outlines and chosen-level instructions with `geometry-preview` status; it never claims a PDF raster check, shares the generation capacity gate, and rejects the same invalid requests.
- Changing draft inputs invalidates an earlier computed preview; color-only inspiration never changes measured geometry.
- Temporary files are removed after success, error, and timeout; capacity is released for the next request.

The provenance tests verify both archived originals by exact byte length and SHA-256. After the final source ZIP is built, verify its contents against the current source and manifest:

```sh
python scripts/package.py
python tests/verify_bundle.py ../Pattern-Engine-Miette-source.zip
```

The bundle check covers ZIP integrity, member paths, hashes, current-source completeness, required runtime assets, excluded dependency/credential-file types, and unchanged originals. Run it after all source and QA-document edits. Write any verification log outside the source ZIP to avoid making the packaged source stale by changing a file included in its own manifest.

## Browser workflow checklist

Use current desktop and mobile browsers. Include at least a narrow phone viewport and a desktop viewport. Record actual pass/fail results and browser versions separately.

- [ ] Home branding reads Pattern Engine, with the source-matched Miette palette, 440 px mobile studio frame, arched hero and floating navigation.
- [ ] Solid-surfaces mode toggles without losing project state; Petal/Mauve/Oat changes only visual intent and survives a Studio save/open without changing the API request.
- [ ] The design, Pattern pieces, and Instructions tabs work with keyboard focus and invalidate computed previews when draft inputs change.
- [ ] All four creation routes open and their next/back actions work.
- [ ] Quiz starts with Clothing, Accessories, Gifts, Home/decor; questions respond to category; result choices are distinct and honesty labels are visible.
- [ ] Unsupported styles do not quietly become “generated” custom patterns.
- [ ] Reference image preview accepts a real image, rejects invalid or oversized inputs gracefully, and supports removal. No image upload occurs during generation.
- [ ] Builder options change project values and the illustrative preview; the generated request uses those same supported values.
- [ ] Chat guide identifies itself as offline/rule-based and handles unknown requests without inventing a working draft.
- [ ] Switching project updates required measurement fields and allowed options.
- [ ] Sample measurements require an explicit action and remain visibly labeled.
- [ ] Inches-to-centimeters-to-inches switching preserves values within display precision, without converting ratios or booleans.
- [ ] Five experience presets work; exact advanced levels 1–10 remain selectable.
- [ ] A measured preview renders the actual draft outlines/cutting list and level-specific text; it is labeled not to scale and geometry-only. Changing inputs clears stale preview results.
- [ ] Both Letter and A4 PDFs download through the real endpoint. Progress, errors, and busy states are understandable.
- [ ] Generated PDFs include the expected instructions, 4-inch test square and page map/tiles where applicable, and fabric cutting information. Envelope pillows and gathered skirts without pockets have no tile/check page.
- [ ] Studio save/update, save a copy, open, rename, delete, export and import work across reloads. Imported invalid JSON has a clear error. HTML-looking titles/notes render as text.
- [ ] The app works without external fonts, analytics, AI services, or CDN access.
- [ ] No horizontal scrolling or clipped important controls occurs at phone width; dialogs and navigation remain usable.
- [ ] Keyboard focus is visible; buttons and fields have accessible names; dialogs are usable without a mouse; validation errors are announced or focusable.
- [ ] Reduced-motion and text-zoom preferences do not prevent normal use.
- [ ] Browser console is free from uncaught errors during normal workflows.

## PDF and sewing checks

Digital checks validate the encoded geometry constraints. For tiled output, raster verification checks the 4-inch test square and overall width/height of each reassembled printed piece; it does not inspect every internal curve point or verify a real printer. Rectangle-only projects are measured cutting plans with no tiled/check page. For each release, inspect rendered PDF pages for cropped labels, overlapping instructions, readable diagrams, complete cutting lists, and correct page maps.

For tiled patterns, physically print the check page at Actual size/100%, measure its 4-inch test square with a ruler, then assemble a representative pattern. For rectangle-only projects, measure the cutting-list dimensions directly on fabric. Check any additional lining/interfacing needs in the booklet; the automated cutting layout covers main fabric. This physical printer test and an actual sewn sample cannot be performed by an automated code-only build. Do not claim them as passed without evidence.

## Deployment checks

- [ ] Build and start the Docker image on the target host; Docker was unavailable in the handoff environment.
- [ ] Confirm nonroot execution, writable temporary storage, health response, and real PDF generation.
- [ ] Confirm HTTPS and access controls if internet hosted.
- [ ] Exercise reverse-proxy timeout, rate limit, body limit, and download handling.
- [ ] Verify no secrets, installed dependencies, local project data, or personal PDFs are in the source archive or Git staging area.
- [ ] Verify the requested GitHub repository exists and is private after an authorized authenticated push.
