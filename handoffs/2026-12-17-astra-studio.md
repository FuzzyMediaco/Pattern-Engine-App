# Pattern Engine studio • 17 December 2026

[Change and deployment record](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/15) · [Website](https://patternengine.app/) · [Screens captured during testing](../docs/qa/atelier/)

The owner requested a conversation that creates and revises original cutting patterns from words, sketches, photos or speech. They authorized publishing to patternengine.app. The earlier home screen ranked existing references and only adapted five designs. For example, the first result for a wedding dress was a glove. Keep references available as a separate tool. Never present a search result, image or generic mesh as a new draft.

## Where to resume

* The signed-in root in `src/App.tsx` opens `src/atelier/Atelier.tsx`. Reference search and the old editor remain at `?workspace=references` and `?workspace=draft`. Account, entitlement, cost controls, legacy file support and existing data remain in place. There is no downloadable application.
* `src/atelier/contract.ts`, `session.ts`, `construct.ts` and `evidence.ts` hold the versioned idea, confirmed dimensions, revision, observation and construction checks. Preserve measurement scope. A three-inch gusset means depth. It must never override an eighteen-inch height. Revisions compare physical geometry and can change the cut inventory. The project library uses this browser’s local storage.
* `worker/atelier.ts` handles bounded OpenAI and Anthropic turns, schema validation and visual review via the existing authenticated provider route. `src/ai/client.ts`, `worker/index.ts` and `worker/providerSchema.ts` share the existing protected infrastructure. On-device mode uses the local design modules and can draft drawn contours without paid access. It has a narrower vocabulary. A cloud reference requires consent. Never use a customer’s photo for a test.
* Current construction tools cover drawn outlines including gussets, shaped volumes with separate appendages, measured garment blocks, bomber and gown structures, bags and fitted surrounds. See `src/local/developable/freeform.ts`, `bridalLayers.ts`, `garments.ts` and `src/local/developable/draft.ts`. Geometry is calculated locally. Keep the existing readiness checks. A padded viola case with a sling and zipped pocket exposed the risk of promising an unsupported feature in prose. Replaying the bad plan now gives a focused limitation.
* `Object3DViewer`, `src/utils/*Assembly.ts`, `sewnForms.ts` and `unfoldAssembly.ts` handle physical copies, selection and movement between flat and assembled states. `src/atelier/Make.tsx`, `src/utils/printTemplates.ts` and `patternExporter.ts` use the drafted pieces for materials, steps and downloads. Consolidating identical paper patterns must preserve every fabric cut and label.

## Reproduction and evidence

Run `npm ci`, `npm test`, `npm run lint`, `npm run build`, then `node scripts/atelier-worker-e2e.mjs` for isolated Worker checks. Use `npx vite preview --host 127.0.0.1 --port 3054` and `python scripts/atelier-browser-check.py http://127.0.0.1:3054/` with Chromium, Playwright and PyMuPDF. The latter uses an isolated account fixture, real browser drafting and downloaded files. The hosted quality workflow exercises the older campaign, editor, scale and export checks as well. See the PR for run results and live QA.

These are browser captures from the design branch. [Start](../docs/qa/atelier/home.png) · [sketch](../docs/qa/atelier/sketch.png) · [sketch result](../docs/qa/atelier/original.png) · [bomber](../docs/qa/atelier/bomber.png) · [seam](../docs/qa/atelier/detail.png). Real provider runs used an isolated account and Workers. Claude used a synthetic reference to draft the [octopus plush](../docs/qa/atelier/plush-2.png). OpenAI produced a [stuffed tower](../docs/qa/atelier/tower-2.png). The [gown](../docs/qa/atelier/gown-checked.png) and [sharper organza ridges](../docs/qa/atelier/alpine-checked.png) replay actual model plans through the revised hem solver. Compare the four overskirt seam paths against the unchanged fitted foundation.

## Release and recovery

Branch `codex/astra-sewing-studio` from `1baad99`, implementation `de5314b` and follow-up in PR 15. Deploy compatible private Worker first with the existing provider-trial build and retained variables, then merge for the public Worker build. No new secrets or schema migrations. Verify signed-in access, private authorization, drawing, an actual revised outline, saved reopening, guide, SVG and PDF from the domain. A successful preview upload alone does not prove deployment.

For rollback restore the prior public pattern-engine version `8e2aabce-296f-4166-a1f7-8c1d3b120623` first and the previous pattern-engine-provider-trial version `969d3445-f0a2-42b9-a2ea-8a1d363560a3` second via Workers deployments. Revert the merge through review before the next build. Retain accounts, billing and browser projects. Older clients cannot edit every new feature. Export project backups before a downgrade.

## Limits and next work

1. Add physical evidence checks for more claimed features. Accessories, specialist cases and arbitrary multi-layer garments can still exceed this toolset. A princess gown with an organza layer does not implement a train or architectural lattice. Check unsupported prompts against the actual cut list.
2. Exercise more reference angles, compound revisions, speech and device keyboards on real phones. Keep new terms and additional spend opt-in. Do not interpret a provider access denial as a successful cloud draft.
3. Previews approximate drape and stuffing. For fit evidence make a muslin, test sleeve and arm openings, check the rib stretch, turn and stuff a sample, then compare finished measurements and update material assumptions. For the gown check the fitted foundation separately from the pointed overlay. Check the printed calibration square at actual size before cutting. Digital results carry no physical fit guarantee.
