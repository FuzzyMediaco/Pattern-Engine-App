# Generative studio handoff · December 2, 2026

## Scope and baseline

The owner reported identical octopus outputs across revisions, a plush photo interpreted as a black kimono, a broken Android Downloads Worker and a crowded phone interface. This work starts from main at e36de64, the merge of [PR #2](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/2), and uses codex/generative-studio. The production Worker is still the existing GitHub-connected pattern-engine service. The current Access decision stays in effect. Keep the downloadable edition self-contained and preserve the existing project library and export gate. [Visual evidence](../docs/qa/generative-studio/README.md)

## Implementation

- Conversation, local reference cues and parameter controls share an optional validated version 1 intent. It compiles to the existing versioned component design. The component geometry and construction graph remain the sources for cut shapes, seam validation, diagrams and PDF/SVG. Previously saved projects remain readable. A manual component edit detaches its generative intent so conversation cannot silently erase a hand-edited graph.
- Swept appendage geometry supplies independently curved, tapered, mirror-shaped upper and underside templates. Each pair attaches to matching banks of a graph-defined opening in the cap seam. Both marks remain printable. The body uses measured, developed sections. The assembled plush preview uses those sections and places the two arm skins on their actual registered root positions. Declared fabric layers have distinct preview colors. The fitted cover’s wall follows its actual face perimeter. The plush thickness and pose remain visual approximations.
- Input can compose an eight-arm octopus, a distinct four-leg and tail plush, and a measured cover with an optional padded top. Requests involving unsupported mechanics get guidance. Pure photo analysis remains heuristic. The active object and confirmed size lead. The crop control and an uncertainty path separate the subject from page chrome. The owner's screenshot records the kimono mistake. A local replay with the clean product image reproduced the context loss and generic suggestion, while the new flow kept the octopus.
- The downloaded HTML renders on Android Chrome at a content URI, where the previous release’s blob Worker failed. The new draft client selects the same bundled solver in the document for this origin and recovers from Worker startup or transport errors elsewhere. Calculation errors remain actionable. Cancellation is supported between preparation, calculation and publication. The current synchronous solver can temporarily block event dispatch during a large calculation. The portable document disables resource egress with a Content Security Policy.
- The composer, draft action, contextual tools and measurements are separate from the pattern view. Mobile layout adapts to the visual viewport when the keyboard opens. Removed duplicate error toasts and the full-width offline overlay. The octopus mark and mauve accent remain.

## Reproduction and release verification

Run the following from the repository root. The optional photo is the public product image from the evidence page. Without it, the browser check creates an original ambiguous screenshot locally.

```sh
npm ci
npm test
npm run lint
npm run build
python -m pip install -r scripts/requirements-campaign.txt
python -m playwright install chromium firefox
python scripts/generative-browser-check.py dist/Pattern-Engine.html --out artifacts/generative-lab
npm run campaign -- --strict
```

On Android, download the HTML from the studio. In Files by Google open Downloads, select the HTML, choose Chrome, then choose Just once. Select or describe a project, preview the pattern, and use Print PDF. For portable projects, open Library & QA and choose Export JSON. Open Import project in the same library to load it. A viewer that displays the file without running scripts needs the Chrome opening path. For an installed offline copy, open the hosted studio in Chrome, choose Install App, and open the home-screen app once while connected so its assets can cache. Deployment commit, production verification and device-specific evidence are recorded in the release PR. [Release PR](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/3)

## Remaining checks

1. Make a muslin octopus sample. Confirm the finished height at comparable stuffing density, fit all eight roots, check reach around the body, verify the cap sits without puckering and track how easily each arm can be turned and filled. Sew the less-rounded revision separately. A numerical seam check cannot establish drape or commercial plush appearance.
2. Sew the axolotl with the specified turning opening, then a padded cover with the intended batting and fabric. Check reinforcement and trim allowance at the limb joins and padding thickness at the cover rim.
3. Extend measured generation through reusable components, including nonradial profiles and other attachment types, using physical samples as acceptance evidence. Add an evaluated local vision option only if it improves difficult photo interpretation on representative devices. Preserve the low-confidence path and original deterministic drafting engine.
4. Extend Android browser/viewer coverage when hardware is available. The portable file has an in-document fallback. Browser storage is origin-dependent, so keep JSON as the transfer and recovery path.
