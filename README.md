# Pattern Engine

Pattern Engine is a sewing-pattern studio that runs on the maker’s device. Describe a project or choose a construction in the guided quiz, review its dimensions and options, then generate the pattern. The same piece data drives the 2D drawing, assembly preview, sewing guide and print exports. All runtime code, fonts and drafting libraries ship with the app.

## Use the offline app

Open **Pattern-Engine.html** in a desktop browser. It includes the studio and its drafting worker in one file and can start without a network connection. From the hosted production build, **Offline app** downloads this file. The hosted studio is also an installable PWA after its first load. Project storage belongs to the current browser and origin. Use **Library & QA → Export JSON** for a portable backup or to move between the hosted and standalone editions.

Try “a blue fleece octopus, 16 inches tall” or “a canvas tote 350 mm wide with a pocket and lining.” Review the dimensions, change the compatible components, and generate. To create a design from individual panels, choose **Custom pieces**. Define rectangles, ellipses or polygons, label their matching stitch edges, and add joins. A join contributes a length check, a matching label on each printed piece and an assembly step. Supply the required body measurements when choosing a fitted garment.

## Constructions and outputs

- Nineteen configurable recipes cover bags, pouches, skirts, hats, wraps, cushions, kitchen and window textiles, and stuffed toys. The geometry uses operations for panels, gores, gussets, caps, straps, pockets, closures and linings. The selected measurements and components determine which parts to cut and how they connect.
- Fourteen additional constructions expose the existing local drafting catalog, including fitted garments, gloves, shark and octopus plushes, and custom panel assemblies. These use the actual measurement set entered for the draft. Local FreeSewing dependencies are pinned in the lockfile.
- Inspect a piece in linked 2D and 3D, rotate the assembly, or use the locally rendered illustration when accelerated 3D is unavailable. Previews show the designed assembly; fit and fabric drape still require a physical sample.
- Export millimetre-scale SVG, tiled Letter/A4, A0 sheets, an illustrated tech pack or the complete project JSON. Print at actual size and check the calibration square before joining pages.
- Library comparison measures saved or imported piece geometry and declared seams. PDF and raster references can be reviewed visually. Reference photographs provide local colour and silhouette cues; the maker confirms construction and dimensions. Dictation requires installed on-device speech recognition in a compatible browser. Typed intake and the quiz run everywhere the studio runs.

## Development

Use Node.js 22.12 or newer and npm. Installing source dependencies requires access to the package registry or a populated cache.

```sh
npm ci
npm run dev
```

```sh
npm test
npm run lint
npm run build
npm start
```

The production build creates a static PWA under `dist/` and the self-contained `dist/Pattern-Engine.html`. The preview server listens on port 3000 by default. No API keys, accounts or backend services are required.

The local rule-based intake and quiz live in `src/local/intake*.ts`. `src/local/construction.ts` composes recipes from shared geometry and construction operations. `src/local/catalog.ts` adapts the existing FreeSewing and custom drafting libraries. `src/local/panelJoins.ts` checks maker-defined seam pairs. `src/utils/assemblyPreview.ts` and the Three.js viewer share assembly geometry. `src/utils/patternExporter.ts` lays out SVG and PDF sheets. Original sources and notices remain under `archive/pattern-engine/`. Both distributions include notices for locally bundled libraries and fonts.

## Cloudflare hosting

The production studio uses the existing Cloudflare Worker named `pattern-engine`. The public entry point is https://pattern-engine.fuzzymedia.workers.dev/. Its standalone download is https://pattern-engine.fuzzymedia.workers.dev/Pattern-Engine.html. Open the downloaded file in a browser to start without internet.

Workers Builds watches `FuzzyMediaco/Pattern-Engine-App` at the repository root. A push to `main` runs `npm ci && npm run build` and `npx wrangler deploy`. Other branches run the same build followed by `npx wrangler versions upload` for a preview. Both build triggers use Node 24.16.0. GitHub and Cloudflare credentials are needed only for release administration.

To roll back, open **Workers & Pages → pattern-engine → Deployments**, select the last known working version and choose **Rollback**. Check the studio, its service worker and the offline download at the same address. Revert the faulty commit on GitHub before the next production push.

## Quality evidence

The [campaign report](docs/qa/CAMPAIGN-REPORT.md) covers 50 named briefs, two wearer profiles, the measured PDFs and comparisons against published construction conventions. The [reproduction guide](docs/qa/CAMPAIGN-METHOD.md) includes the offline harness. The [sew-test shortlist](docs/qa/SEW-TEST-SHORTLIST.md) identifies five physical samples to make first.

A failed construction check blocks cutting-sheet and tech-pack exports. Project JSON remains available to repair or share the brief. Print at actual size, check both the 100 mm and 4 in calibration marks with a ruler, and sew a test version before cutting final garment fabric.

## Component workbench

Describe a **tapered cover** with its large diameter, small diameter and axial length, or choose **Component design** in the quiz. Build from measured panels, caps, tapered walls, fitted perimeter bands, ellipsoid gores and custom outlines. Connect named edges, choose how they should meet, and edit a finished project through **Edit component design**. Draft each size from its own measurements. The [component workbench gallery](docs/qa/component-gallery/README.md) shows the offline workflow and links to the print checks.

Try **cross-section cover** for a measured shell, **cross-section plush** for a closed shell with a turning gap, **branched stuffed creature** for limb openings, or **fitted skirt** for a measured woven skirt with an invisible zipper. Enter actual measurements in the workbench before cutting. In a supported shell's Assembly view, **Study fabric** runs locally. The Tech Pack can show all steps or one illustrated seam at a time. [Release gallery](docs/qa/production-gallery/README.md) · [Physical sew-test protocol](docs/qa/COMPONENT-SEW-TESTS.md)
