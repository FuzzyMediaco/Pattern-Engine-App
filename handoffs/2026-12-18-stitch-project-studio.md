# STITCH project studio · 18 December 2026

> The owner subsequently authorized full member rollout. The release hold and owner-only advice below are historical. See [the engineering library handoff](2026-12-18-stitch-engineering-library.md).

## Release decision

**Draft PR [#16](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/16) stays on `codex/stitch-project-studio`.** The new workflow works for the examples below. The broader result falls well short of the requested 54 independently reviewed designs out of 60 with zero known invalid cutting exports. Do not promote a count of software checks to a release score. Production has no changes from this branch.

The source baseline is `77c3d6c431bdc401b42df199afaff5246d36f563` on GitHub and Relay Code main, PR #15. The Relay release record for project-pattern / pattern-engine-app names that commit at release 72, Worker `pattern-engine`, deployment `922533a4-8cbd-4ada-9b58-2baa590063f5`, version `4b930342-5d52-432e-8d7e-0cdbbb9e0606`. No public or private Worker was published. No live account change, migration, billing change or API key change was needed. The public domain remains [patternengine.app](https://patternengine.app). There is no offline application download.

The first implementation commits are [6fbb3db](https://github.com/FuzzyMediaco/Pattern-Engine-App/commit/6fbb3db61fc651390fcb731fe6f4f036646dafb0) and [8452b7b](https://github.com/FuzzyMediaco/Pattern-Engine-App/commit/8452b7b888393ade6e2434f71669967794d3f5ad). This handoff and its adjacent evidence are on the same branch. The original 200 briefs and the 60 additional prompts are versioned in [docs/qa/stitch](../docs/qa/stitch).

## Product decision

The maker wants a conversational designer that follows changing intent across photos, sketches, voice, text, assembly and print. The immediate failure was a request for soft office maternity trousers for an inexperienced sewist with a waistband that can actually be let out. A static trouser base and a referral for a second pattern do not solve that problem. Other examples include a bag with a protected cable path, a removable insulated organizer, and a lined bomber with an inside zipper.

The supplied Alder experiment made a good case for a well-organized kit and a teaching scene. Its pocket revision could leave the lining and pocket with different apertures. The key addition is a project that tracks which fabric the maker has already cut, revises linked work together and teaches the risky step on scrap. Preserve material roles, actual copies, orientations, negative space, confirmed dimensions and prior good work through future edits. Never use height, weight or pregnancy stage to invent measured fit, or use an illustration as fit evidence.

## What changed

- **Intent and revisions.** The studio in `src/atelier/` links the conversation, editable dimensions, project history, maker controls, diagrams, assembly studies, lessons and print panel. `worker/atelier.ts` gives both existing providers the new actions. `src/stitch/plan.ts`, `actions.ts`, `requirements.ts`, `changes.ts`, `continuity.ts` and `assurance.ts` validate parameters, resolve scoped edits and maintain feature inventory. The local resolver can supplement or override model actions. This is bounded construction support. The proposed general-purpose interactive tool loop is still incomplete.
- **Trousers.** The measured woven block, band, front and back rises, dressing opening, hem, ease, paired adjustment settings, button shields, tabs, reinforcement and registration live in `src/stitch/trouser*.ts` and `trousers.ts`. Switch from pre-slotted elastic to tabbed pleats without changing the measured leg. Check band position, seat, thigh, inseam and both rises. Missing inputs keep the fitting study provisional. Unconfirmed elastic pitch must never override minimum fabric tab spacing.
- **Jacket and lining.** `src/local/developable/bomber*` and `src/stitch/jacketWindow.ts` register the window across layers. A half-inch shortening took both stitch boxes from 146.05 to 133.35 mm. The support width changed from 170.05 to 157.35 mm. Keep a compatible zipper unless a change is requested. Marking the lining, sewing the box and slitting it are distinct irreversible states.
- **Bags and mixed uses.** `src/stitch/carry*.ts` and `src/local/bags.ts` provide a removable cable route, faced exit, battery retention, separately dimensioned insulation, lining and shell, divider and wipes opening. A request for a mounted socket needs a mounting template. Never silently substitute a loose cable or imply electrical certification. Moving the exit can be a correct mark-only edit. Thickness changes need new cutting geometry.
- **Teaching and progress.** `LessonStudio`, `LessonScene`, `Mechanism`, `MechanismStage`, `FitMechanisms`, `MakerPanel` and the stitch lesson, spatial, record and progress files provide linked views, staged controls, stills and checkpoints. The view is instructional. There is no validated cloth simulation. Work is recorded per copy and project in the local workspace. Undo cannot erase a slit. A replacement zipper is never consent to replace a cut lining. The document kit intentionally omits private project state. Do not assume cross-device progress synchronization.
- **Paper and shopping.** Sizing, shopping, practice, issue and kit utilities feed `Make.tsx`, `patternExporter.ts` and export checks. The archive contains a local index, a guide, practice sheet(s), scale pattern PDF, SVG and a manifest with per-file hashes. There is support for selective tile replacement. A changed layout requires replacing the affected board. The narrow fusible example is checked against usable width. The shopping estimate still needs actual stock, directional cutting, recovery and sample checks.
- **Independent review fixes.** Added regressions for mixed-unit edits, unrelated constraints, lead side retention, irreversible work, mismatched per-copy cut marks, altered seam allowances and stale or reordered directions. Validate exact mark multiplicity and each physical copy. The PDF inspection caught a double stroke on coincident zero-allowance insulation boundaries. The exporter now paints it once. All four affected PDFs passed without tolerance changes. The final print review also exposed colliding labels on the narrow release tabs. Shared legends require equal per-copy marks and preserve every transfer. Handled equivalent implicit and explicit rectangle closure on cut-to-size backing.

## What was actually tested

| Test | Evidence and limits |
| --- | --- |
| Local suite | 321 tests passed, TypeScript app and Worker checks passed, production build passed. Vite reports large chunks and ineffective dynamic imports involving assembly and the viewer. Nine Python PDF inspection tests passed. Website-only build and dry-run Worker checks passed. |
| Historical regression | Strict 50/50 briefs and 33 × 80 parameter variations, 2,640 fully checked. Earlier targeted sweeps covered 216 trouser combinations and 36 carry combinations. These test known constructions. |
| Workers | Cloud, external providers, gateway, account, corpus, voice, online studio and Atelier scripts passed on local Workers. Replay passed all 16 paid examples after fixes with zero new calls. |
| Real text APIs | Local, authenticated Worker pair using synthetic accounts. After initial failures, both providers handled four starts and four edits each. All 16 cleared draft checks and reopened. The separate trial below is harder. 109 paid calls across all runs, estimated **$1.376110** in total before credits or tax. [Methods, costs and failures](../docs/qa/stitch/provider.md). |
| Generalization | In the additional 60 text requests, 17 cleared initial software checks, 30 reached a limit, nine returned questions, two produced intake warnings and two produced construction errors. Ten of the 17 follow-ups cleared checks. Six changed outlines, three changed marks only, one was unchanged. Some first drafts missed essential functions. [All provisional inventories reviewed](../docs/qa/stitch/transfer-review.md) and [raw paid results](../docs/qa/stitch/provider-heldout.json). The paid trial predates the last intake fixes. No fresh blinded multimodal result. |
| On device | The final 200 original prompts plus edits and 60 additional prompts plus edits ran without inference. 27/200 and 18/60 initial drafts cleared downstream checks. Respect the separate warnings and absent signals. [Results](../docs/qa/stitch/device.json) and [interpretation](../docs/qa/stitch/device-review.md). These are different trials from the paid runs. |
| Browser | Built local studio, synthetic owner fixture, Chromium software WebGL and Firefox, phone-sized and desktop viewports across light and dark. Five starts, edits, lessons, supplies, downloads and reopening. Every edited SVG differed from its predecessor and matched the reopened SVG byte for byte within its browser. Cut contours, stitch paths, fold flags and physical quantities agreed across browsers for all ten kits. Legacy change, undo, redo, restoration, mobile drawing and failure paths passed. Three additional A4, Letter and A0 kit checks. No device, live billing, signed-in production or physical printer test. |
| Paper | [Ten measured Letter PDFs](../docs/qa/stitch/paper.json) across five initial and updated projects. 440 pages including maps, 157 template comparisons, maximum calibration error 0.008 mm, maximum sampled outline distance 0.125 mm and maximum raster size error 0.13 mm. A separate jacket fixture had 60 cutting tiles. Nine replacement tiles covered five visibly changed interiors. Compositing those replacements over the original reproduced all updated tile interiors at 130 dpi. This second fixture differs from the 53-tile browser jacket. |

### Compare the actual exports

[Four before-and-after studies](../docs/qa/stitch/pattern-changes.pdf) show reduced excerpts of the actual browser-exported vectors. These are for comparison only. The 24 × 18 mm exit moves 95.2 mm on the plain backpack and 117.6 mm in the combined version. In the latter, left means the left part of the available dry zone beyond the bottle divider. The bore diameter stays at 84 mm as the outer stitch diameter increases from 94 to 98 mm. The user must still check the loaded assembly.

### Review the screens

| Project | Assembled study | Mechanism |
| --- | --- | --- |
| Maternity trousers | [Fitting view](../docs/qa/stitch/screens/trousers-view.webp) | [Adjustable waistband](../docs/qa/stitch/screens/trousers-study.webp) |
| Bomber | [Shell](../docs/qa/stitch/screens/jacket-view.webp) | [Lining, support and pocket](../docs/qa/stitch/screens/jacket-study.webp) |
| Backpack | [Shell](../docs/qa/stitch/screens/backpack-view.webp) | [Cable route](../docs/qa/stitch/screens/backpack-study.webp) |
| Organizer | [Tote](../docs/qa/stitch/screens/organizer-view.webp) | [Bottle and divider](../docs/qa/stitch/screens/organizer-study.webp) |
| Combined bag | [Shell](../docs/qa/stitch/screens/hybrid-view.webp) | [Both studies available](../docs/qa/stitch/screens/hybrid-study.webp) |

The mobile lesson fixture shows [checking the silk](../docs/qa/stitch/screens/phoneprompt.webp), [stitching the box](../docs/qa/stitch/screens/phonebox.webp) and [opening the window](../docs/qa/stitch/screens/phonecut.webp). The result is a schematic construction aid. No physical sewing or timed beginner comparison against general chat took place.

## Reproduce and continue

Use the pinned dependencies and the Python requirements from the quality workflow. Run in a clean checkout of this branch. The transfer command regenerates the device report including timings. Save any intentional comparison before replacing it. The replay uses saved inputs without API spending.

```sh
npm ci
npm test
npm run lint
npm run build
python scripts/check-website-build.py dist
python -m unittest discover -s tests -p 'test_*.py'
npm run campaign -- --strict --output artifacts/stitch/campaign --reports artifacts/stitch/reports
node --import tsx scripts/stitch-provider.mjs --replay
node_modules/.bin/tsx scripts/stitch-transfer.ts
npx wrangler deploy --dry-run --outdir artifacts/stitch/worker
node scripts/check-cloud-worker.mjs artifacts/stitch/worker/index.js
node scripts/atelier-worker-e2e.mjs
```

Serve the built assets locally with `python -m http.server --bind 127.0.0.1 --directory dist 3588`. In a second shell with Playwright Chromium and Firefox available run the following.

```sh
python scripts/stitch-browser.py http://127.0.0.1:3588/ artifacts/stitch/browser --measure
python scripts/stitch-browser.py http://127.0.0.1:3588/ artifacts/stitch/firefox --firefox --compare=artifacts/stitch/browser
python tests/stitchPaperKit.py http://127.0.0.1:3588/ artifacts/stitch/formats
python scripts/atelier-browser-check.py http://127.0.0.1:3588/ --out artifacts/stitch/legacy
```

1. **Prove essential features before accepting a design.** Follow [the inventory review](../docs/qa/stitch/transfer-review.md). Prioritize independent openings, casings and closures, selectable inserts and folded or loaded states. Today a supported carrier can still miss the requested mechanism. Do not hardcode the challenge objects, count a refusal as success or relax tolerances. Test reuse on a kilt and unrelated adjustable objects. The full twelve capabilities and all 200 designs remain goals.
2. **Complete planning and transfer.** Provide planner feedback with operation-level evidence, bounded alternative strategies, retained constraints and costs. Verify meaningful changes and visual likeness independently. Keep existing voice and photo controls. Test direct photo, sketch, multimodal follow-ups, genuine phone input, cross-device continuation and a timed comparison with a standalone kit. The current 60 are no longer blind. Use new independent cases and a separate reviewer. Check approval and actual provider prices before paid experiments. Never store credentials or raw customer photos in artifacts.
3. **Release only after the requested review.** Keep `VITE_STITCH_WRITES` unset or `owner` for the candidate. This is a build-time UI switch for new v2 authoring, never an access control. `read` disables writes and `all` expands authoring after acceptance. Retain v1 and v2 readers. Preserve server-side access controls, quotas and budgets. Verify both compatible Workers, accounts, save/restore, revisions, downloads, progress and signed-in production. Reconcile both main refs with the tested tree and deployed version. There is no production rollback to perform today. After a future rollout, disable new writes while keeping v2 readable, then restore compatible public and private versions together as necessary. Preserve user data and budgets.
4. **Physical proof is separate.** Fit trousers seated and through dressing, test button retention and stretch recovery, sew the zipper window on supported silk scraps, verify jacket mobility, wash and load the divider, test bottle removal and real hardware clearance. Document any physical result separately. No electrical, medical, thermal or load-bearing certification is implied.
