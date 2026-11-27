# Offline Pattern Engine studio release handoff

**27 November 2026 · FuzzyMediaco/Pattern-Engine-App**

**Live and verified.** PR #1 merged into `main` as `d07dc6d45ccda1b0650c8886a76e815c424c7cc3` at 2026-11-27T22:04:38Z. Cloudflare automatically deployed the merged application. Both production URLs below were verified. Subsequent handoff-only commits serve the same app bytes.

[Open the studio](https://pattern-engine.fuzzymedia.workers.dev/) · [Download the self-contained HTML](https://pattern-engine.fuzzymedia.workers.dev/Pattern-Engine.html) · [Merged release PR #1](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/1) · [Campaign archive on Drive](https://drive.google.com/file/d/1GoqkehyaXX0Nl8rin29Gur25dHD6WkX0/view)

## Owner’s brief and decisions

The owner identified this app repository and its `offline-pattern-studio` branch as the source for the release. The older `FuzzyMediaco/Pattern-Engine` repository had previously supplied the Worker. The studio is for a sewist using her own measurements, often with her phone nearby. The problem was commercially sold AI-generated patterns that print incorrectly or fail to resemble the intended sewn object.

The brief called for private, free-to-use, on-device drafting from reusable geometric operations. It covers intake, generation, 2D, a local approximation of the assembled object, skill-adjustable instructions, storage and print exports. The owner required a 50-brief reference campaign, improvements with regression tests, mauve and white branding, the approved octopus, phone and desktop screenshots in both themes, and automatic GitHub-to-Cloudflare deployment. The original written handoff reserved merging to the owner. The owner subsequently explicitly authorized and requested the merge, deployment, verification and a live test link. They chose **Keep the current access setting** for Cloudflare. They later requested this dated handoff and a clean stop without adding features. [Original engineering brief](../docs/handoff/CODEX-HANDOFF.md)

## What shipped

- **Local studio.** The branch that replaced the older main already contained the move away from Gemini. The release keeps drafting, rendering, guide rewriting, SVG/PDF generation and project storage on device. All runtime libraries, icons and fonts ship with the app. The hosted PWA can reopen offline after its first successful load. The standalone HTML can open cold in a desktop browser. Browser storage is local to each origin. Project JSON transfers work between the two editions.
- **Drafting and validation.** Nineteen modular recipes and fourteen additional catalog or custom constructions produce dimensioned pieces. Each physical cut copy has named boundaries with joins, finishes, folds or openings. The graph records seam direction, ease, placement marks, material, grain and construction order. The release fixed sizing, neck and hip openings, cap and collar fit, pockets, toy fins, cut allowances, markings, material layout and yardage. Unsupported or incomplete geometry blocks print. A legacy project can still be backed up as JSON and repaired. Each requested grade needs its own measurements and checks.
- **Outputs.** The same design drives the SVG sheet, tiled Letter/A4, A0, the illustrated tech pack and editable project JSON. The print cover has metric and imperial calibration marks and tile registration. Label placement and leader lines were checked on crowded sheets. The jacket guide splits its material layout into nine readable panels. The jogger welt retains its fusing instruction without redundant labels on the cut edge.
- **UI and accessibility.** The release retains the approved octopus and locally bundled Outfit, Plus Jakarta Sans and JetBrains Mono. It adds a plum dark theme, larger phone targets, illustrated measurement help, unit correction, clearer export status and a secondary assembly approximation. The skill slider changes a completed project’s instructions without changing its geometry. The gallery covers nine screens at 390 and 1440 pixels in both themes, a blocked export and two printed pages. [Screenshot gallery and interaction checks](../docs/qa/screenshots/README.md)
- **Hosting.** The static app uses the existing Cloudflare Worker `pattern-engine` under `fuzzymedia.workers.dev`. Gemini, Firebase, Express and Google AI Studio runtime scaffolding were removed from the deployed source. The historical engine sources and notices remain in `archive/`. No production API keys, user accounts or database were introduced.

## Evidence and limits

| Measure | Original offline branch | Release |
| --- | ---: | ---: |
| Briefs passing every required digital gate | 0/50 | 50/50 |
| Briefs passing the reference gate on every tested body | 0/50 | 50/50 |
| Mean score across six reference dimensions per primary brief | 1.203/3 | 2.637/3 |
| Parameter trials passing the full gate | 0/2,640 | 2,640/2,640 |

Eighteen garment briefs ran on two independently measured bodies, giving 68 runs and 339 measured templates in the final Letter PDFs. The largest discrepancy in a printed template’s reassembled raster bounds was **0.275 mm**. The largest calibration discrepancy was **0.008 mm**. The limits are 0.5 mm per cut template, 0.25 mm on each axis of the 100 mm and 4 in squares, and 1.5 mm for mating seams unless the design declares ease. The 33-family sweep used 80 parameter combinations per family. All 66 repeated contour comparisons matched. The original offline branch yielded all four output formats for 37 briefs, and 13 were unsupported. None of its 55 generated PDFs passed the new calibration requirements.

All 105 publisher PDFs from the owner's Drive index matched their listed SHA-256 hashes, covering 1,171 pages. The 50 briefs used 37 distinct corpus references and 49 distinct primary public URLs. The comparisons include 145 matched measurements and identify whether they refer to a body, a cut template or a finished object. Where a source supported only some proportions, the score records partial credit. No source outline was copied or traced. The private reference PDFs stay outside the repository and distribution. [Full campaign report](../docs/qa/CAMPAIGN-REPORT.md) · [Per-brief and per-body results](../docs/qa/campaign-results.json) · [Comparison notes](../docs/qa/reference-scores.json) · [Source verification](../docs/qa/corpus-verification.json)

The Drive ZIP is 54,694,109 bytes. All 942 member hashes were verified after packaging, and the uploaded size was confirmed. Archive SHA-256 is `15be92bad9254e95a96f88a6058a7b9853dacc30c04b14bf0fc759d0d371fefa`. It contains the actual generated before/after files, briefs, measurements, scores and screenshots. [Drive archive](https://drive.google.com/file/d/1GoqkehyaXX0Nl8rin29Gur25dHD6WkX0/view)

## Code and release history

| Location | Responsibility |
| --- | --- |
| `src/local/intake*.ts`, `construction.ts`, `blocks.ts`, `expandedRecipes.ts` | Rule-based intake, confirmed measurements and composable drafting operations |
| `src/local/catalog*.ts`, `archive/pattern-engine/studio/` | Local FreeSewing/custom adapter, named seams and source-backed geometry corrections |
| `src/local/constructionGraph.ts`, `graphBuilder.ts`, `offsetBoundaries.ts`, `materialLayout.ts` | Per-copy coverage, marking checks, measured seam matching, allowances and actual fabric placements |
| `src/local/skillGuide.ts`, `src/utils/assemblyPreview.ts`, `src/components/Object3DViewer.tsx` | Skill-level language and on-device assembly previews |
| `src/utils/exportReadiness.ts`, `patternExporter.ts`, `techPackLayout.ts` | Export gate, production drawing/PDFs and material marker panels |
| `src/App.tsx`, `src/components/`, `src/index.css`, `brand/pattern-engine/` | UI, measurement entry, local project library and visual identity |
| `scripts/campaign.mjs`, `campaign-*.mjs`, `measure-pattern-pdf.py`, `score-campaign.py` | Offline browser runs, deterministic sweep, independent PDF inspection and reference scoring |
| `docs/qa/campaign-snapshots.json` | Exact source, renderer and ordered-input fingerprints for staged runs and their release replays |
| `wrangler.jsonc`, `public/_headers`, `.github/workflows/quality.yml` | Static Worker, caching and downloadable HTML, plus PR campaign CI |

Release branch `codex/quality-campaign` starts at immutable offline baseline `f0c3b8c71f8a9149797be3db1b2f3c087f34a818`. The prior Google-based main was `5eca7c6`. Release milestones include `49ce7e4` (Worker), `3b0bfc6` (reference inputs), `9c10696` (geometry and verification), `5e3cb2b` (UI), `71e3701` (campaign CI), `d9a691e` (maps, joins and skill levels), `7bc17eb` (jacket and shark), and `91aee97` (final application and ink inspector). PR head `a15702070fe9c233b667433cb1fb24b215cc4be6` adds the complete campaign evidence. The feature branch is retained for provenance. A docs-only checkpoint remains on `codex/offline-release-handoff` from before deployment. This file on `main` supersedes that checkpoint.

## Deployment and verification

The merge triggered production build `184fbdcc-039c-4528-9fc0-1b8d08065893`. Cloudflare assigned 100% of traffic to Worker version `164d1a73-8ccf-4519-af7f-e38c15a7dc7a` at 22:05:35 UTC. Production tracks `main` via Workers Builds. Non-main branches upload preview versions. Both use repository root `/`, Node 24.16.0 and `npm ci && npm run build`. Production deploys with `npx wrangler deploy`. Previews use `npx wrangler versions upload`. The Worker serves real files for the service worker, manifest and HTML download, with long-lived caching for hashed assets and revalidation for the application shell.

The [GitHub campaign run](https://github.com/FuzzyMediaco/Pattern-Engine-App/actions/runs/46072870871) passed both jobs before merge. The release passed 72 JavaScript/TypeScript tests, seven independent Python PDF-inspector tests, TypeScript lint and the production build. The independent CI campaign repeated both revisions, scored the reference comparisons and packaged its artifact.

On the production origin, Chromium installed the service worker, reloaded offline, drafted the tote and exported a 14-page Letter pattern, a 7-page illustrated guide and editable JSON. Firefox opened the production download in a fresh context from `file://` with networking disabled. The standalone made zero HTTP requests. Its 3,537,481-byte SHA-256 matched the tested preview and local build, `1f23deeb9bc531812ec05c4888cb1eb712eeaca8758b8353686b4c2ca6e50860`. The website served the download as an attachment with revalidation.

The application-equivalent preview also passed all ten levels on one three-piece tote. Its instructions shortened from 362 to 210 words across the levels while piece and construction-graph hashes stayed constant. The cold standalone made zero HTTP requests. [Preview evidence](../docs/qa/campaign-preview-smoke.json) · [Production checks recorded on the PR](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/1)

The November 17 Worker version `a42630d7-9f5d-43d8-a7de-4f61ccfa3b46` remains in version history. For a release incident, select a known working version under **Workers & Pages → pattern-engine → Deployments → Rollback**, verify the public studio and download, then revert the faulty source on main before the next build. [Deployment and rollback guide](../README.md#cloudflare-hosting)

## Remaining work and how to resume

1. **Sew the five samples.** Start with the C20 boxed tote, C33 envelope cushion, C43 octopus, C11 gathered skirt and C01 crew-neck T-shirt. Use the exported JSON to identify the exact brief. Measure both calibration squares on paper before cutting. The shortlist gives the measurements and observations to record for each piece. [Physical test shortlist](../docs/qa/SEW-TEST-SHORTLIST.md)
2. **Record physical evidence.** Fit in motion, drape, shrinkage, stretch recovery, stuffed shape, stress at handles and seams, and a specific printer’s scaling still require real materials. No sample was physically sewn in this release. The jacket campaign covers the single centre-back vent. Double-vent and unvented versions remain gated pending their own seam and lining verification. The assembly view is an approximation. Attach actual measurements and project JSON to any future discrepancy.
3. **Resume development from current main.** Run `npm ci`, `npm test`, `npm run lint` and `npm run build`. The build emits both the PWA and `dist/Pattern-Engine.html`. For a geometry or PDF change, reproduce the exact case, add a regression, inspect a real exported PDF, replay the affected construction families, then rerun the full campaign. The reproduction guide gives the Python/Chromium setup and strict commands. [Campaign reproduction guide](../docs/qa/CAMPAIGN-METHOD.md)

Preserve explicit seam allowances, copy counts, material orientation and independent size inputs. Keep unresolved constructions visibly blocked and portable as JSON. Maintain the damage tests for erased, recolored and oversized PDF strokes. Do not loosen tolerances or copy reference geometry to improve a score. There is no known failing release gate or unfinished application change at handoff.
