# Pattern Engine: Codex handoff

**Historical quality campaign brief.** The website-only release supersedes the installation, offline access and deployment instructions recorded below. Current access and development instructions are in the [repository README](../../README.md).

Written 2026-11-27 by Claude for Codex. Read this whole file before changing anything.

## 0. The job in one paragraph

Pattern Engine is a sewing-pattern studio for the owner's wife, who has sewn for about two years. Her
complaint that started this project: patterns sold online are often AI-made, wrong, and do not match the
product photo. Pattern Engine must produce patterns that are **accurate, sewable and true to scale, every
time**, with instructions written at the skill level she picks (1-10). Your job: (1) prove and improve
pattern quality with a 50-pattern test campaign against real reference patterns, (2) bring the UI/UX up to
the standard described below, (3) move hosting off Google AI Studio onto Cloudflare with GitHub `main`
auto-deploying. Finish all of it. Report honestly what is proven and what still needs a sewn sample.

## 1. Where everything is

| Thing | Location |
|---|---|
| Repo | `FuzzyMediaco/pattern-engine-app` |
| **Base branch for all work** | `offline-pattern-studio` (newest; fully on-device, no API keys, no backend) |
| `main` | Older Google AI Studio build: Gemini drafting, Express `server.ts`, Firebase. Being replaced. |
| Offline drafting code | `src/local/` (`construction.ts`, `blocks.ts`, `softToys.ts`, `bags.ts`, `flatGoods.ts`, `catalog.ts` = FreeSewing adapter, `panelJoins.ts` = seam pair checks, `intake*.ts` = rule-based intake + quiz) |
| Exports | `src/utils/patternExporter.ts` (SVG, tiled Letter/A4, A0, tech pack, JSON) |
| UI | `src/App.tsx`, `src/components/*`, tokens in `src/index.css` |
| Brand assets | `brand/pattern-engine/` (approved octopus logo; read its README) |
| Tests | `tests/*.test.*` (`npm test`) |
| Original engines (history + lessons) | `archive/pattern-engine/` |
| Existing Cloudflare Worker | `pattern-engine` (manually deployed 2026-11-17 from the older `FuzzyMediaco/Pattern-Engine` repo; **no Git build trigger**) |

### Reference corpus (owner's Google Drive, folder "Pattern Engine")
- `Pattern Engine/Data/`: 105 publisher PDFs, PE001-PE105, in 20 subfolders of 5 plus 5 loose files.
- `Pattern Engine/Data/Pattern-reference-index.csv`: one row per PDF with category, subcategory, pages,
  vector pages, layers, observed terms, **public source URL, public PDF URL**, Drive URL and SHA-256.
- `Pattern Engine/Tools/Pattern-building-blocks.md`: prior structural study of the corpus. Its rules are
  binding (summarised in section 4).
- `Pattern Engine/Tools/105-pattern-structural-review.pdf`: contact sheets of every reference.
- `Pattern Engine/Tests/` and `Pattern Engine/Build/`: empty; put campaign outputs in Tests (section 5.6).
- Folder link: https://drive.google.com/drive/folders/1ukzrx4RslHDUO9fJiCm1M7lWlFo_9uRF

If you cannot reach Drive, download each reference from the **PDF URL column** of the CSV and verify it
against the SHA-256 column. If a URL is dead, mark it unavailable and ask the owner for the Drive copy.
The building-blocks note mentions `corpus-with-drive.json` and `analysis/PE001.json...PE105.json`; they
were not found in Drive. Regenerate what you need.

**Copyright:** the references are a private study set. Never copy, trace, embed or ship their outlines,
text or images in the app, tests or repo. Store only derived numbers (piece counts, dimensions,
ratios, markings present) and the reference ID.

## 2. Ground rules

1. Work on a new branch from `offline-pattern-studio`, e.g. `codex/quality-campaign`. Commit in small,
   described steps. Open one PR into `main` at the end (section 7). Do not merge it yourself; merging
   deploys to the live site. Ask the owner.
2. Everything must run offline: no API keys, no network calls at runtime, no AI service drafting
   geometry. Geometry is computed by code from dimensions/measurements.
3. Never claim fit or sewability that was not tested. Numeric checks prove the pieces fit each other and
   print at true scale; only a sewn sample proves fit and drape. Say so in the app and in your report.
4. `npm test`, `npm run lint` and `npm run build` must pass at every commit you push.

## 3. Lessons from earlier versions (do not repeat these mistakes)

- **AI-invented coordinates** (the `main` branch asks Gemini for 8-20 vertices per piece) are the exact
  failure the owner's wife complained about. Keep drafting deterministic.
- **Uniform scaling is not grading.** `main` makes XS-2XL by scaling one shape +/-5%. Each size must be
  drafted from its own measurements and re-checked.
- **Loose seam tolerance.** `main` passes seams 4 mm apart and whole patterns up to 12 mm. Target:
  mating seam lengths equal within **1.5 mm (1/16 in)** unless ease/gathering is declared and stated.
  A failed check must block export, not just warn.
- **Checks only on edges the drafter chose to declare** miss missing seams. Every edge must be either a
  join, a hem/finish, a fold, or an explicit opening.
- The first engine (Python, in `archive/`) had the right verification habits; carry them over:
  draft the seamline and offset to the cutline; mirror hem allowances so folded hems lie flat;
  reject self-intersecting outlines (tight curves need a seam allowance smaller than their radius);
  re-measure the exported PDF by rasterising it, re-assembling tiles and measuring each piece and the
  calibration square; run a parameter sweep across thousands of measurement combinations.

## 4. Pattern-quality rules (from the corpus study; binding)

- An object is defined by **piece connectivity**, not its silhouette. Store an editable brief plus a graph
  of surfaces: dimensions, material, grain / stretch / pile directions (three different things), boundary
  curves, cut instances, openings, named seam intervals. Joins reference real edges with orientation,
  ease and insertion order. Generate instructions from the same graph.
- Cut lines are offsets of stitch lines. Folds and finished edges can have different allowances.
- Build new objects from general operations (planar boundaries, developed prism walls, cylinder and cone
  development, shaped longitudinal panels, caps, gusset bands, repeated tapered panels, surface details,
  closures). Never look up a stored outline by object name.
- Before export check: finite geometry, closed cut outlines, valid offsets, positive area, usable turning
  openings (plush/cushions), cut counts, non-overlapping attachment intervals, seam lengths, paired
  notches, every seam in every requested size.
- Printing: 72/25.4 pt per mm, exact calibration square, trim/overlap marks, sheet map, size legend,
  single-size export option. PDF layers are not automatically sizes.
- A dimensioned rectangle with clear cutting instructions is a legitimate pattern piece.
- Unsupported or unresolved construction must stay unresolved and say so. It must never silently become
  an unrelated generic pattern. Photos give style and proportion, never measurements.

## 5. The 50-pattern quality campaign

### 5.1 Build the harness first
Add a headless script (e.g. `scripts/campaign.ts`, run with `npm run campaign`) that drafts from a list of
briefs using the same code path as the app, exports SVG + tiled PDF + tech pack + project JSON for each,
and writes a machine-readable result per pattern. It must run offline in CI.

### 5.2 The 50 test briefs
Spread them across the corpus categories so every kind of construction is exercised. Suggested mix:

| Group | Count | Examples (match to corpus rows where possible) |
|---|---|---|
| Garments: tops, dresses, outer layers | 10 | tank top, T-shirt, camisole, boxy top, shirt, poncho, vest, wrap/apron dress, gathered dress, short cape |
| Garments: lower body | 8 | gathered skirt, circle skirt, A-line/pencil skirt with darts, elastic-waist pants, shorts, hi-low skirt, yoga skirt, pull-on joggers |
| Bags and cases | 8 | flat tote, boxed tote, bucket tote, hobo bag, zip pouch, cosmetics case, sunglasses case, jewelry roll |
| Head, hand, utility accessories | 6 | beret, bucket/tweed cap, headband, mitten, wrap belt, dog collar |
| Home: cushions, covers, kitchen, storage | 10 | envelope cushion, boxed cushion, bolster, neck roll, pillow sham, placemat, coaster, French-press cozy, storage bin, cafe curtain |
| Plush and sculpted forms | 8 | octopus, snake, shark, turtle, two-panel animal, gusseted animal (elephant/giraffe type), penguin/otter body, triangle play ball |

For each brief record: object, size/measurements used (use realistic adult sizes; for garments include at
least two different body sizes), fabric, instruction level (cover 1, 4, 7 and 10 across the set).

### 5.3 Automated checks on every generated pattern (must all pass)
- All section-4 export checks.
- Mating seams equal within 1.5 mm or a declared, labelled ease/gather ratio.
- Finished dimensions equal the brief within 1 mm (bags, cushions, flat goods) or body + stated ease
  (garments). Openings large enough: pull-on waist >= hip + 25 mm, neck without closure >= head + 25 mm,
  plush turning gap >= 50 mm, bag strap length as stated.
- Markings present where needed: grainline on every piece, fold brackets, notches on every join longer
  than 100 mm, nap/pile arrows for napped fabric, stretch arrows for knits, turning gaps, dart legs equal.
- Cut counts consistent with mirroring and folds; cutting layout fits the stated fabric width; yardage
  derived from that layout.
- PDF re-measure: calibration square 100 mm (and 4 in) within 0.25 mm; each piece's printed bounding box
  equals the drafted one within 0.5 mm after tile re-assembly.
- Instructions: every piece used, every join appears once in a sensible order, wording matches the chosen
  level (level 1 explains every term; level 10 is terse shorthand), no step references a missing piece.

### 5.4 Compare against references
For each of the 50, pick the closest **Drive corpus** pattern(s) by the CSV category/subcategory and at
least **one publicly available pattern online** for the same or a similar object (FreeSewing, publisher
free-pattern pages, etc. Record the URL). Compare at matched finished size:
- Piece inventory: which pieces each has, extra or missing pieces, and whether the difference matters.
- Proportions: key piece dimensions and ratios (e.g. gusset width to body depth, gore count and taper,
  crotch extension to hip, sleeve cap to armhole, strap width, turning-gap placement).
- Allowances and conventions: seam allowance size, hem depth, interfacing/lining pieces.
- Markings and symbols coverage (grain, fold, notches, darts, nap, turning gap, placement marks).
- Construction order and completeness of instructions; what a sewist would get stuck on.
- Print/usability: page count, page map, calibration, labels.
Score each dimension 0-3 and write a short note. Record only derived numbers, never copied geometry.

### 5.5 Improve, then re-run until it holds
Group the failures into a taxonomy (geometry, seam matching, markings, missing pieces, sizing/grading,
layout/yardage, instructions, export, UI), fix root causes in the drafting operations (not per-object
patches), add a regression test for each fix, and re-run all 50. Also extend a parameter sweep so each
construction is drafted across a wide range of sizes with zero failures. Repeat until:
- 50/50 pass every automated check,
- no reference comparison scores 0 on any dimension, and the average is >= 2.5,
- the sweep reports zero failures.
If a construction cannot meet this, label it "experimental" in the app and in the report rather than
hiding the gap.

### 5.6 Deliverables of the campaign
- `docs/qa/CAMPAIGN-REPORT.md`: method, the 50 briefs, scores before and after, failure taxonomy, fixes,
  what is proven, what is not.
- `docs/qa/campaign-results.json`: per-pattern data.
- Generated outputs (PDF/SVG/JSON/tech pack) zipped and uploaded to Drive `Pattern Engine/Tests/` if you
  have Drive access; otherwise attach to the PR as an artifact and say where they are.
- `docs/qa/SEW-TEST-SHORTLIST.md`: the 5 patterns the owner's wife should physically sew first (cover a
  bag, a cushion, a plush, a skirt and a top), each with what to check while sewing.

## 6. UI / UX standard

Keep the existing visual language; refine it, do not replace it.

**Brand and tokens** (already in `src/index.css`; extend, do not fork):
- Mauve-and-white, soft and feminine but crisp. Tokens: bg `#FDFBFC`, surface `#FFFFFF`, tinted
  `#F9F4F7`, border `#EADFE6`, ink `#271C24`, muted `#6E5A67`, accent `#9D5C7A`, accent-deep `#7C3F5B`,
  soft `#F6ECF1`. Approved logo mauve `#994665`, soft cream `#FBF7F4`.
- Type: Outfit (display), Plus Jakarta Sans (body), JetBrains Mono (measurements, codes). All bundled
  locally; no CDN.
- Use the approved octopus logo from `brand/pattern-engine/` for favicon, PWA icons (incl. maskable),
  apple-touch icon and header wordmark. Its README says these are not yet wired into the manifest: do it.
- Add a proper dark theme from the same palette (plum surfaces, light ink), following system preference.

**Experience principles:**
1. Built for a phone first (she sews with her phone nearby): 16 px side gutters, 44 px touch targets, no
   horizontal scroll, readable at arm's length. Then make desktop generous, not stretched.
2. One clear path: describe or pick -> measurements -> fabric -> skill level -> preview -> print. Show
   where she is. Every screen has one obvious primary action.
3. The 1-10 skill level is central. Keep it visible, explain each level in one line, and let her switch
   level on a finished pattern without re-drafting (geometry identical, wording changes). Level 1 explains
   every term where it is used; level 10 is shorthand.
4. Measurements: show only the ones this project needs, each with a "how to measure" tip and an
   illustration; inches/cm toggle; catch typos (values far out of range, centimetres typed as inches).
5. Honest status, plainly worded: what was checked (seams match, prints true size), what was assumed,
   and "sew a test version first" for garments. No fake confidence, no invented capabilities.
6. Preview the pattern pieces large and legible; the 3D/assembly preview is secondary and labelled as
   an approximation. The printed PDF must look as polished as the app: clean labels, legend, page map,
   calibration square first.
7. Empty, loading and error states are designed, friendly and tell her what to do next.
8. Accessibility: WCAG AA contrast, visible focus rings, labelled inputs, keyboard reachable, respects
   reduced motion.
9. Motion is subtle and purposeful (transitions under 200 ms); no gimmicks.
10. Copy is warm, short and plain. No jargon without an explanation at levels 1-5.

**Check your own work visually:** run the app, take screenshots at 390 px and 1440 px of every main
screen in light and dark, and of a printed PDF page, and include them in the PR. Fix anything cramped,
misaligned, low-contrast or confusing before you call it done.

## 7. Hosting: off Google AI Studio, onto Cloudflare, auto-deploy from GitHub `main`

Current state (verified 2026-11-27): the Cloudflare account has a Worker named `pattern-engine`, last
deployed 2026-11-17 from the older `FuzzyMediaco/Pattern-Engine` repo. It has **no Git build trigger**,
so nothing deploys automatically today. `main` of this repo is a Google AI Studio project.

Do this:
1. Remove the AI Studio / Firebase / Gemini leftovers from the branch you will merge: `metadata.json`,
   `firebase-applet-config.json`, `firebase-blueprint.json`, `firestore.rules`, `security_spec.md`,
   `server.ts`, `src/server/`, `.env.example` (Gemini key), `dev-dist/`, and the `@google/genai`,
   Firebase, Express and `ws` dependencies, if present. Keep `archive/` for history.
2. Add `wrangler.jsonc` for a static-assets Worker reusing the existing name so the address stays the
   same:
   ```jsonc
   {
     "name": "pattern-engine",
     "compatibility_date": "2026-11-27",
     "assets": { "directory": "./dist", "not_found_handling": "single-page-application" }
   }
   ```
   Make sure the service worker and `Pattern-Engine.html` offline download are served correctly, and add
   sensible cache headers (`public/_headers`): long cache for hashed assets, no-cache for `index.html`,
   the manifest and the service worker.
3. Connect GitHub to Cloudflare with **Workers Builds** on the `pattern-engine` Worker:
   repository `FuzzyMediaco/pattern-engine-app`, production branch `main`, build command `npm ci && npm run build`,
   deploy command `npx wrangler deploy`, root directory `/`, Node 22.12 or newer (set `NODE_VERSION`).
   Enable preview builds for non-production branches. If you have Cloudflare API access, create the build
   configuration and trigger through the Builds API; installing the Cloudflare GitHub app on the
   `FuzzyMediaco` account may require the owner to click through once in the Cloudflare dashboard
   (Workers & Pages -> pattern-engine -> Settings -> Builds -> Connect). If you cannot do a step, write the
   exact clicks in the PR description instead of skipping it.
4. Verify: a push to a non-main branch produces a preview URL that loads and drafts offline; after the
   owner merges the PR, the production URL serves the new build. The previous deployment stays in the
   Worker's version history for rollback.
5. Do not add accounts, a database or a backend. Ask the owner whether to put Cloudflare Access (email
   login) in front of the site; do not add it unasked.
6. Update `README.md` with how deployment works and how to roll back.

## 8. Definition of done

- [ ] Campaign harness runs offline; 50/50 patterns pass all automated checks; reference comparison
      average >= 2.5 with no zeros; sweep has zero failures. Report, results JSON and shortlist committed.
- [ ] Root-cause fixes with regression tests; `npm test`, `npm run lint`, `npm run build` green.
- [ ] UI meets section 6, with light/dark screenshots at phone and desktop width in the PR.
- [ ] Skill levels 1-10 work offline end to end and change wording only.
- [ ] AI Studio/Firebase/Gemini code removed; `wrangler.jsonc` and headers added; Workers Builds
      connected to `main` (or exact owner steps documented); preview deploy verified.
- [ ] One PR into `main` with: summary, before/after scores, screenshots, deployment status, and an
      honest list of what still needs a sewn sample. Do not merge; the owner merges.
