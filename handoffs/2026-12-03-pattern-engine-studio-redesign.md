# Pattern Engine studio redesign

December 3, 2026. This release implements the interface plan approved after the live desktop and phone audit. The baseline was `7bae345` on `main` in `FuzzyMediaco/Pattern-Engine-App`. The implementation branch is `codex/studio-interface-redesign`.

## Owner's brief

Review the whole site interactively before changing it. Make the interface compact, modern, and focused on the current sewing task, from sign-in and project intake through the pattern, 3D assembly, and sewing steps. Use icon-led controls, collapsible secondary panels, light and dark themes, the approved octopus mark, and mauve as an accent. Animate the logo during real drafting, then show the actual assembly. Preserve the website account gate, saved projects, and true-scale printing. Ship the verified interface to [patternengine.app](https://patternengine.app/).

The live audit found that the phone export toolbar and 3D controls crowded or covered the work, the illustrated instructions sat behind extra clicks, and desktop split mode spent space on a duplicate assembly thumbnail. The sign-in form, provider and billing states, photo consent, account-scoped libraries, and existing rendering and drafting behavior were part of the acceptance surface.

## Implementation

| Area | What changed | Where to resume |
| --- | --- | --- |
| Shared interface | Compact, named Lucide controls with 44 px targets, focus treatment, responsive native dialogs, and the existing theme palette. Dialogs support Escape and return focus to their opener. | `DESIGN.md`, `src/studio.css`, `src/components/StudioControls.tsx` |
| Sign-in and accounts | Simplified sign-in with a real octopus example, show-password control, account settings sheet, provider chooser, password change and owner controls. Existing account and checkout conditions still drive the UI. | `AccountGate.tsx`, `AccountMenu.tsx`, `studioAccount.css` |
| Intake and revisions | One composer for a new idea or a revision, with example briefs, photo crop, voice, consent, and guided measurements. Measurements and component editing use contextual sheets. Failed or canceled requests retain the input. Retry clears only the text and photos from the retried request. | `src/App.tsx`, `IntakeRail.tsx`, `AdaptiveQuizModal.tsx`, `ReferenceCrop.tsx`, `VoiceClip.tsx`, `ComponentWorkbench.tsx` |
| 2D and 3D | One full-height workspace. Desktop split view pairs one pattern with one assembly. Conversation and piece details collapse independently. Both views share piece selection. The 3D controls reserve space below the model. Resize and redraw within one frame, pause drawing while hidden, and retain an actual draft-rendered still during setup. | `DraftingCanvas.tsx`, `PieceInspector.tsx`, `Object3DViewer.tsx` |
| Loading | The approved octopus paths curl inward during the real drafting job. Motion follows the OS setting. Cancel stops the job and preserves the proposed project. Newly generated projects open in the actual assembly if available. The assembly libraries load on demand so intake can start sooner. | `PatternLoading.tsx`, `src/App.tsx`, `src/studio.css` |
| Pattern export | A single sheet offers PDF/SVG, paper size, scale guidance, blockers, piece size, and the page map. The visible sheet count and PDF exporter use the same occupied-tile calculation. | `PatternExportSheet.tsx`, `src/utils/patternExporter.ts` |
| Sewing guide | Opens on the first unfinished step on load. Step index, diagrams, seam walks, skill settings, supply details, layout, and guide PDF use the existing pattern and construction graph. | `TechPackView.tsx`, `SewingGuide.tsx`, `SeamWalk.tsx`, `sewingGuide.css` |
| Library | Search, local-device save/reopen, import/export, comparison, delete confirmation, and undo of the most recent deletion. Owner and separate member workspace identities are retained. | `LocalLibrary.tsx`, `src/local/library.ts` |

## Reproduce the checks

[Before-and-after captures and measured export results](../docs/qa/studio-redesign/)

Run `npm ci`, `npm test`, `npm run lint`, and `npm run build`. Install the browser-test requirements in `scripts/requirements-campaign.txt` and Chromium and Firefox for Playwright. Start `npm run preview -- --port 3010` in a separate process. Use a localhost URL for the fixture scripts.

- `python scripts/check-studio-layout.py http://localhost:3010/ --out artifacts/studio-redesign` exercises the real editor in both themes at phone and desktop sizes. It checks dialog focus return, keyboard-space layout with three photos on a short landscape screen, 44 px icon targets, cancel/redraft, desktop panel independence, 3D dock placement, displayed PDF sheet counts, progress navigation, and library recovery.
- Use `scripts/component-preview-check.py`, `scripts/production-browser-check.py`, and `scripts/generative-browser-check.py` for measured components, fabric study and a fitted skirt, followed by the 12-inch octopus and its revisions, an axolotl, and a padded cover. Fixtures export and measure real PDF and SVG data.
- Use `scripts/verify-garment-studio.py` for saved bomber, wedding dress and blazer files. It compares the cut outlines to the stored SVGs, compares assembly poses by pixels, steps through selected seams in the existing guide, and checks actual vector dimensions and PDF links.
- `scripts/check-account-browser.py`, `scripts/check-account-library-isolation.py`, `scripts/voice-browser-check.py`, and `scripts/cloud-design-browser-check.py` exercise logged-in UI behavior with synthetic sessions or provider responses. The workerd suites cover the real gateway and local database contracts. These checks can run without owner credentials or billable inference.

## Release and resumption

Cloudflare Workers Builds tracks `main` for the existing `pattern-engine` Worker, using `npm ci && npm run build` and `npx wrangler deploy`. The previous production version was `b73dbcb0-f70e-4ca6-9c0f-bd64ff4af0d8` at `7bae345`. The release PR records the production build, deployment and smoke-test result. The private design Worker and D1 schema are outside this interface release. For a release regression, use a normal Git revert to rebuild from main or roll the public Worker back to the recorded previous version when urgent. Match the running version to a Git commit before resuming changes.

1. Verify an actual Android and an iOS device with the software keyboard open, camera and microphone permission flows, VoiceOver or TalkBack, and touch orbit. The cloud tests represent keyboard space by changing the real browser viewport. They do not exercise an OS keyboard.
2. Profile 3D load and interaction on a modest device. Software-rendered cloud browsers are suitable for checking controls and assemblies, with hardware timing still to be measured.
3. For changes to fit, cloth, or construction behavior, retain the canonical geometry and physically sew representative samples. The interface and vector exports are digitally verifiable. Worn drape and fabric study remain approximate. A successful preview cannot verify physical fit.
4. Keep the app behind the current website sign-in. Retired downloads stay gone. Use the existing fixture accounts for UI tests and keep live provider credits and billing settings out of the redesign workflow.
