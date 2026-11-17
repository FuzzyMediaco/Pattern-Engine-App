# Pattern Engine 3

A working sewing-pattern application with an embedded parametric drafting engine and vector PDF exporter.

Live app: https://pattern-engine.fuzzymedia.workers.dev/

## Use it

Choose a construction, enter body measurements or finished dimensions, choose paper and seam allowance, and select **Generate PDF**. It calculates real cutting pieces and downloads the print file. There is no sample mode or required backend connection in the browser workflow.

**Download app** saves a complete standalone HTML file containing the UI, drafting algorithms, dependency code and PDF renderer. Open it in a browser to run the tool locally. Project JSON files make portable backups; browser storage holds local saves.

## Implemented construction types

Kimono robe, hoodie, sweatshirt, joggers, complete sweatsuit, tailored sport-coat jacket, button-down shirt, T-shirt, circle skirt, zero-waste top, stretch-knit gloves, stuffed animal, octopus plush, shark plush, boxed tote, envelope cushion and custom pieces.

Garment and several toy drafts use the MIT-licensed FreeSewing 4.10.2 collection. The kimono, stretch glove, simple animal, tote, cushion and custom geometric drafting algorithms are in this repository. Custom pieces accept rectangles, ellipses and polygon coordinates, with explicit cut counts and notes.

The listed constructions are implemented. This is not an arbitrary-image-to-perfect-garment solver. Stretch gloves are a simple two-panel knit construction, not a leather-glove draft. Complex garment construction requires sewing skills. Print the calibration page and make a test version before using final fabric; computational checks cannot establish physical fit.

## Exports

- Tiled Letter and A4 PDFs at actual size with 5 mm overlap, registration borders and per-piece row/column maps.
- A0 copyshop sheets and one full-size PDF sheet per piece.
- Full-size vector SVG and portable project JSON.
- PDFs include a 100 mm square, an exact four-inch ruler, cutting labels, material notes, construction sequence and measurement record.

## Build and run

Node.js 24. No API keys or credentials are required for local use.

```sh
npm ci
npm run build
npm test
npm start
```

Open http://localhost:8743. `PORT` can override the port. `docker compose up --build` runs the same Node application on localhost:8000.

The build produces `dist/worker.mjs`, `dist/Pattern-Engine.html`, `dist/build-manifest.json`, and `web/studio.js` / `web/studio.css`. All dependencies are pinned in the lockfile. The HTML and PDF engine use no external CDN or runtime AI service.

## Code map

| Path | Purpose |
| --- | --- |
| studio/catalog.mjs | Construction registry, required measurements and supported options |
| studio/draft.mjs | Validation, FreeSewing adapter, custom geometry, seam offsets and layout |
| studio/pdf.mjs | True-scale vector export, tiling, calibration and sewing booklet |
| studio/browser.mjs | Working interface, project storage, import/export and local generation |
| studio/cloudflare-worker.mjs | Production HTTP API and app distribution |
| scripts/build.mjs | Reproducible browser, standalone HTML and Worker builds |
| tests/studio.test.mjs | Geometry, dimension, export, API and application regression checks |
| DESIGN.md | Interface tokens, behaviours and responsive contract |

`app/`, `engine/`, the earlier frontend files and Python tests are retained as historical v2 implementation. They are not used by the v3 workspace or production Worker. The default npm checks exercise v3. See docs/ARCHITECTURE.md, docs/DEPLOYMENT.md and docs/QA-v3.md for current implementation and verification.
