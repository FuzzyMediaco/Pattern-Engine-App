# Pattern Engine

Pattern Engine is a browser-based sewing-pattern studio. Describe a project or choose a construction in the guided quiz, review its dimensions and options, then generate the pattern. The same piece data drives the 2D drawing, assembly preview, sewing guide and print exports. All runtime code, fonts and drafting libraries ship with the app.

## Open the studio

Open the website and sign in or create a Pattern Engine account. The studio checks your session online, then loads the drafting editor. Designs are saved to the current account’s library in this browser. Choose **Library & QA → Export JSON** to back up a project or move it to another browser. [Pattern Engine](https://patternengine.app/)

Try “a blue fleece octopus, 16 inches tall” or “a canvas tote 350 mm wide with a pocket and lining.” Review the dimensions, change the compatible components, and generate. To create a design from individual panels, choose **Custom pieces**. Define rectangles, ellipses or polygons, label their matching stitch edges, and add joins. A join contributes a length check, a matching label on each printed piece and an assembly step. Supply the required body measurements when choosing a fitted garment.

## Constructions and outputs

- Nineteen configurable recipes cover bags, pouches, skirts, hats, wraps, cushions, kitchen and window textiles, and stuffed toys. The geometry uses operations for panels, gores, gussets, caps, straps, pockets, closures and linings. The selected measurements and components determine which parts to cut and how they connect.
- Fourteen additional constructions expose the existing local drafting catalog, including fitted garments, gloves, shark and octopus plushes, and custom panel assemblies. These use the actual measurement set entered for the draft. Local FreeSewing dependencies are pinned in the lockfile.
- Inspect a piece in linked 2D and 3D, rotate the assembly, or use the locally rendered illustration when accelerated 3D is unavailable. Previews show the designed assembly; fit and fabric drape still require a physical sample.
- Export millimetre-scale SVG, tiled Letter/A4, A0 sheets, an illustrated tech pack or the complete project JSON. Print at actual size and check the calibration square before joining pages.
- Library comparison measures saved or imported piece geometry and declared seams. PDF and raster references can be reviewed visually. Reference photographs provide local colour and silhouette cues; the maker confirms construction and dimensions. Voice capture and provider features depend on browser support and account access. Text intake and the guided quiz are available after sign-in.

## Development

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm test
npm run lint
npm run build
npm run preview
```

The production build writes the website to `dist/`. In production, the Cloudflare Worker serves the website and verifies the account session. The preview server serves the frontend on port 3000. To exercise sign-in locally, run the browser fixture in a second terminal. It supplies a test account and fixed provider responses.

```sh
python -m pip install -r scripts/requirements-campaign.txt
python -m playwright install chromium firefox
python scripts/component-preview-check.py http://localhost:3000/ --out artifacts/component-lab/ui
```

The local rule-based intake and quiz live in `src/local/intake*.ts`. `src/local/construction.ts` composes recipes from shared geometry and construction operations. `src/local/catalog.ts` adapts the existing FreeSewing and custom drafting libraries. `src/local/panelJoins.ts` checks maker-defined seam pairs. `src/utils/assemblyPreview.ts` and the Three.js viewer share assembly geometry. `src/utils/patternExporter.ts` lays out SVG and PDF sheets. Original sources and notices remain under `archive/pattern-engine/`. The website build includes third-party notices for bundled libraries and fonts.

## Cloudflare hosting

The production studio uses the Cloudflare Worker named `pattern-engine`. The canonical source repository is `FuzzyMediaco/Pattern-Engine-App`. The Worker serves the studio and account APIs at the custom domain. [Pattern Engine](https://patternengine.app/)

Build the site with `npm ci && npm run build`. A release requires the correct Cloudflare account and authenticated Wrangler access. Verify the login form in a fresh browser and make sure the editor loads after sign-in. The file served at `/sw.js` retires previously installed workers and clears their cached app shells when they reconnect.

## Quality evidence

The [campaign report](docs/qa/CAMPAIGN-REPORT.md) covers 50 named briefs, two wearer profiles, the measured PDFs and comparisons against published construction conventions. The [reproduction guide](docs/qa/CAMPAIGN-METHOD.md) includes the isolated geometry and PDF harness. The [sew-test shortlist](docs/qa/SEW-TEST-SHORTLIST.md) identifies five physical samples to make first.

A failed construction check blocks cutting-sheet and tech-pack exports. Project JSON remains available to repair or share the brief. Print at actual size, check both the 100 mm and 4 in calibration marks with a ruler, and sew a test version before cutting final garment fabric.

## Component workbench

Describe a **tapered cover** with its large diameter, small diameter and axial length, or choose **Component design** in the quiz. Build from measured panels, caps, tapered walls, fitted perimeter bands, ellipsoid gores and custom outlines. Connect named edges, choose how they should meet, and edit a finished project through **Edit component design**. Draft each size from its own measurements. The [component workbench gallery](docs/qa/component-gallery/README.md) shows component design and editing and links to the print checks.

Try **cross-section cover** for a measured shell, **cross-section plush** for a closed shell with a turning gap, **branched stuffed creature** for limb openings, or **fitted skirt** for a measured woven skirt with an invisible zipper. Enter actual measurements in the workbench before cutting. In a supported shell's Assembly view, **Study fabric** runs locally. The Tech Pack can show all steps or one illustrated seam at a time. [Release gallery](docs/qa/production-gallery/README.md) · [Physical sew-test protocol](docs/qa/COMPONENT-SEW-TESTS.md)
