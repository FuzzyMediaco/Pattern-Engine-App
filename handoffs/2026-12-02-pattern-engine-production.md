# Pattern Engine production handoff · December 2, 2026

## Objective and decisions

Continue [PR #2](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/2) in the canonical `FuzzyMediaco/Pattern-Engine-App` repository. Review current `main` and the archived architecture recommendations. Deliver measurable sewing improvements, exercise the real application and print exports, retain the approved mauve-and-white octopus identity and offline architecture, and merge and deploy once the release gates pass. Keep claims proportional to the physical evidence. Keep the current Cloudflare Access setting. The older separate `Pattern-Engine` repository is obsolete. [Architecture review branch](https://github.com/FuzzyMediaco/Pattern-Engine-App/tree/docs/architecture-review-2026-12-01/docs)

## Delivered implementation

- The release builds on the first component workbench (`861f3eb`) and the measured shell and garment development (`93a6add`). The base for both was `3789249`. See [PR #2](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/2) for exact release commits, checks, deployment verification and rollback evidence.
- `src/local/developable/loft.ts` and `loftDesign.ts` draft stitched side panels and caps from ordered, possibly offset cross-sections. They preserve actual flat triangle edge lengths and report the perimeter shortfall against a smooth ellipse. The workbench edits section heights, axes and offsets. The target engine also connects tapered limbs to reserved openings with matched start/end marks and a turning gap.
- `src/local/developable/fit.ts` generates mirrored fitted woven skirt quarters, waist darts, an invisible zipper opening and a bound waist. Body dimensions, ease and declared finished dimensions remain distinct. Each size is drafted from a separate measurement set. The graph and export gate check sewn waist, hip, zipper and clearance. The technical PDF includes measurements and ease for exported fitted sizes.
- `src/local/developable/design.ts`, `draft.ts`, `constructionGraph.ts`, `libraryFormat.ts` and `exportReadiness.ts` connect the draft to the existing typed bundle, validation, save/reopen and print gate. The new project fields are optional in the versioned component schema. Keep them optional when reading prior projects. Never invent a shape or measurement to make a failed validation pass.
- `src/local/developable/loftAssembly.ts`, `cloth.ts` and `cloth.worker.ts` connect the sewn panels for complete single-target shells. The fabric study runs in a bundled Worker and can animate gravity, floor contact and filling approximation without a network. The original 2D and 3D workspaces, local photo evidence and tracing, project library, undo/redo, PWA and offline download are retained. The Tech Pack offers one illustrated step at a time as well as the existing full guide.
- `src/local/materialLayout.ts` compares the original packing against a more compact grain-aligned arrangement for component stock. Copy count, mirror, grain, fold area and spacing are preserved. Existing archive/catalog packing uses the original planner.
- [Detailed implementation and performance](../docs/architecture/2026-12-02-developed-shells-and-fit.md) · [Representative gallery and browser captures](../docs/qa/production-gallery/README.md) · [Physical sew-test protocol](../docs/qa/COMPONENT-SEW-TESTS.md)

## Verification and evidence

- The original release regression obligations are 50 briefs with 68 exported runs and 2,640 dimension trials. The PR workflow runs the historical baseline and current campaign independently without public network connections in the drafting browser.
- `tests/component-sweep.test.ts` keeps the earlier 216 component variations and adds 288 loft, branch and fitted variations, for 504 in total. `tests/development.test.ts` checks exact triangle development, worn dimensions, malformed/unsupported geometry, closure and branch failures, portability and welded simulation topology.
- The 8 original fixture designs are tested on Letter, A4 and A0 (24 PDFs). The 6 additional fixture designs are tested on the same formats (18 PDFs). For the added fixtures, the highest difference across surveyed vector outlines was 0.125 mm, vector width/height 0.002 mm and the raster width/height 0.169 mm. The measured A0 skirt template is 277.5 × 648.001 mm at the cut line, against 277.5 × 648.0 mm expected. The varied skirt has independently drafted curves and darts for both sizes. The new files are computational and digital evidence. [Measurements](../docs/qa/production-measurements.json)
- Firefox verifies the cold `file://` build without HTTP traffic. The checks cover drafting, fabric playback, saving and reopening, fitted measurement confirmation, SVG export and the technical PDF. Visual captures include 390 px and 1440 px light/dark and 820 px light. The PR describes hosted Chromium service worker and downloadable HTML checks with exact release metadata. Use its `offline-pattern-quality` Actions artifact for PDFs, project JSON, SVGs and source measurements. [Quality workflow](https://github.com/FuzzyMediaco/Pattern-Engine-App/actions/workflows/quality.yml)
- Draft median 4.5–13.2 ms, solver median 56–151 ms under the recorded Node/Xeon harness. No new runtime packages, model download or provider hook. [Performance record](../docs/qa/production-performance.json)

## Deployment

Production is the existing Cloudflare Worker `pattern-engine`, served from `dist` by `wrangler.jsonc`. The GitHub connection automatically builds `main`. Its output includes `Pattern-Engine.html` with `Content-Disposition: attachment` from `public/_headers`. That single file is self-contained and uses a separate browser-local project library. Use project JSON for transferring work between the Worker/PWA and the standalone copy. `isSecureContext` and browser storage policies can affect installation and saving. [Live studio](https://pattern-engine.fuzzymedia.workers.dev/) · [Offline HTML](https://pattern-engine.fuzzymedia.workers.dev/Pattern-Engine.html)

Exact production verification and the deployed commit are maintained in the [PR release record](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/2). The last known good earlier Worker version was `de59a0b5-73a0-4e40-887c-820f12333270`. To recover from a confirmed production regression, inspect Workers deployments first and roll back the Worker to the last verified version. Preserve browser project data and the current Access setting. Fix on a branch and test before deploying again.

## Reproduce or resume

```sh
npm ci
npm test
npm run lint
npm run build
python -m pip install -r scripts/requirements-campaign.txt
python -m playwright install chromium firefox
python -m unittest discover -s tests -p 'test_*.py'
python scripts/component-preview-check.py dist/Pattern-Engine.html --out artifacts/component-lab/ui
python scripts/production-browser-check.py dist/Pattern-Engine.html --out artifacts/production-lab/ui
npx tsx scripts/production-fixtures.ts /tmp/pattern-engine-fixtures.json
npx tsx scripts/production-benchmark.ts /tmp/pattern-engine-fixtures.json
for paper in letter a4 a0; do
  npm run campaign -- --fixture-file /tmp/pattern-engine-fixtures.json --paper "$paper" \
    --skip-sweep --strict --output "artifacts/production-lab/$paper" \
    --reports "artifacts/production-lab/$paper/reports"
done
npm run campaign -- --strict
```

1. Sew the fitted skirt muslin first, then the equipment cover, offset cushion and branched creature. Walk the seams and record actual fit, material and measurements before changing ease, zipper requirements or cloth assumptions. Preserve fixture IDs and store revised samples as new evidence.
2. Extend fitted components methodically with front/back balance, armholes and eased sleeve caps, lining turn-of-cloth and hem/binding trueing backed by samples. User-defined grading must reconcile seam lengths across separately measured sizes. The existing specialized recipes remain available for jackets, shirts, bags, toys and other families.
3. Add household and original-object paths beyond the bounded elliptical developer. Concave/multi-lobed targets, imported arbitrary 3D meshes, distortion-driven seam placement, general materials/strain solving and branch-aware drape remain open. The new shell engine uses straight triangulated interfaces and measured mismatch for the elliptical target.
4. Extend the assembly simulation only with independently checked deformation, contact and performance. The current solver has a floor and approximate volume, with no body or self-contact collision. Branched and fitted previews remain schematic. A more attractive rendering does not certify a construction.
5. Improve natural language, multi-view image proposals and selective questioning with a measured offline evaluation set. Photos supply silhouette evidence and calibrated scale when available. They do not establish exact dimensions on their own. Keep learned proposals structured and keep the deterministic drafting engine responsible for paths, sewing, and export protection. Keep paid services, accounts and mandatory model downloads out of the offline workflow.
6. Measure manual print and cut usability, Safari/iOS installation, screen reader paths and real low-end mobile performance. Current laboratory is Firefox and Chromium on Linux with viewport emulation for small screens. Robust polygon nesting for overlaps, material stretch models, directional plaid and general grading remain follow-up areas.

Universal prompt-to-pattern generation and commercial-grade fit for arbitrary fabrics and bodies are open objectives. No physical sewing or independent garment fitting was performed for the new specimens. Capture those results before raising their verification levels.
