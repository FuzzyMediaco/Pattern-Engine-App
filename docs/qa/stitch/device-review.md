# On-device design transfer review

Run `node_modules/.bin/tsx scripts/stitch-transfer.ts` from the repository root. The final counts, diagnostics, part inventories and revision comparisons are in [device.json](./device.json). [briefs.json](./briefs.json) preserves the 200 original challenges in order. [heldout.json](./heldout.json) contains 60 more text prompts written for this evaluation, six per category. The same agent wrote and ran the latter. Subsequent runs after changes are regression checks. An independent blind review remains open.

Every case has an initial attempt and an edit. The device receives only the brief, followed by the edit. If no draft specification exists, the second attempt receives both prompts. Titles sometimes contain context absent from the actual brief. In these cases a useful response could be one targeted question. The recorder retains the specific failure and never treats a generic draft as complete.

## How to interpret this evidence

- The runner calls the local interpreter, drafting engine and export checks directly. It also records the separate conversation warning in `intakeGap` and still examines the underlying draft. Software export checks concern that draft alone. A clear result does not establish that the requested object is present or that the UI offered it to the user.
- `missing` records absent structural signals for the tags shared by each pair of briefs. A generic closure could satisfy a weak closure signal while the intended pocket still lacks its own zipper. Conversely, an absent signal can reflect a naming difference. The per-brief `proof` field is the actual question a reviewer must resolve.
- `outlineOverlap` compares physical copies including quantities. A score of 1 means the sampled stitch and cut vertices match to 0.01 mm. A moved pass-through can correctly keep the outlines and update the marks. A replacement project can score 0 and still be completely wrong. The separate seam comparison includes registered geometry and orientation.
- Latency is local Node execution in milliseconds, including fast negative classifications. It excludes network time and human interactions. No API spend, model inference, browser testing, physical sewing or resemblance approval is included here.

## First diagnostic run before follow-up changes

Of 200 retained briefs, 34 produced a draft with clear software checks. Of those 34, 30 lacked at least one weak feature signal. Of the 60 additional briefs, 19 produced a clear draft and 13 of those lacked signals. Only one of 34 comparable original pairs changed sampled outlines. Four of 16 comparable holdout pairs changed outlines. None of these counts is a design success rate. Use the machine-readable results for the current run.

The following observations come from comparing the actual recorded inventories and active dimensions with the briefs during that first run.

| Cases | Observed failure or useful evidence |
| --- | --- |
| S001, H003, H018 | Both adjustable band methods appeared. Relative edits left travel or inseam unchanged. H018 lacked ankle drawcords. An exact slot pitch can preclude a requested total change. Explain the closest attainable settings. |
| S021, S028, H011 | A gown or skirt was recognized. Structural support, walking godets and the gathered capelet still need separate evidence. |
| S061, S081 | The bottle and cable components produced new panels. The first follow-ups left the insert dimensions unchanged. A divider shift and connector clearance need their own measurements. |
| S093, S097, S109, S115, S135, S145 | The parser selected a daypack or wearable skirt when an electronics detail, skirt-shaped accessory or cleanup feature dominated a different object's description. Require a compatible host before accepting the detail. |
| S161, S162, S163, S170, S177 | A body shape alone cannot establish articulation, removable access, angled frond roots, a working beak or layered petals. Inspect each requested mechanism individually. |
| H009 | The opening shortened from 146.05 to 136.05 mm, stock zipper stayed 170 mm, and collar changed from woven to corduroy. The dedicated jacket tests separately inspect measured SVG boxes, cross-layer joins and the scrap exercise. |
| H020, H023 | A revision switched from tote to pouch. A brush pouch became a daypack even though its bottle diameter changed. Outline variation alone would reward both errors. |
| H025, H031 | The cable exit moved in the marks while cut outlines stayed fixed. Insulation changed from 5 to 7 mm and resized dependent cuts. H025 still lacked tablet padding, which the intake check flagged. |

For a release-quality claim, inspect each paired proof manually against the intended host, essential components, usable access, revised mechanism and preserved constraints. A generic plan, a passing check or a large outline change cannot substitute for that review.
