# Pattern Engine reconstruction evidence

December 3, 2026. These records come from the canonical repository’s candidate branch. The review used fitting samples, synthetic briefs and synthetic references.

## Bomber jacket

![The archived bomber and the set-in reconstruction](bomber-before-after.webp)

The original project from the earlier gallery had 16 narrow body strips, five strips per sleeve, two yokes and a collar. It passed the original numerical seam checks. The reconstructed version uses the same archived fit data and a continuous back, mirrored fronts, shaped set-in sleeves, lining, zip facings, patch pockets and folded rib trim. The archived sample’s greenish color persists in the comparison. A separate OpenAI session used the brief “A brown bomber jacket.” [Archived project and print package](../garment-studio-release/claude-bomber/) · [Live generated brown bomber](openai-brown-bomber.webp)

| Evidence | Archived output | Reconstructed output |
| --- | ---: | ---: |
| Distinct printable templates | 29 | 11 |
| Physical fabric cuts | 29 | 18 |
| Letter sheets | 101 | 47 |
| A4 sheets | 100 | 45 |
| A0 sheets | 6 | 4 |

The owner reported 113 sheets for the original result on their device. The rerun used the archived project and the earlier exporter for the original column. Repacking the archived project in the candidate gave 84 Letter, 87 A4 and 5 A0 sheets. The smaller reconstructed piece inventory accounts for the rest of the reduction.

The independent reviewer found ten reversed trim joins in the first reconstruction. After the repair, all 50 ordered joins mapped their endpoints within 2.685 mm in both construction and approximate worn poses. All 11 cut outlines matched the SVG to within 0.125 mm in each printed format. Maximum raster extent error was 0.108 mm. This is a dimensional check on a single archived fitting sample. [Letter metrology](bomber-letter-measurements.json) · [A4 metrology](bomber-a4-measurements.json) · [A0 metrology](bomber-a0-measurements.json)

The live brown bomber produced a four-page A0 print, a portable project file and a visible zipper and pocket pair. The live review found a documentation mismatch between the shell segment and the whole zipper path. The code now registers both installed paths as shell plus waistband and prints the stop position. Inspect the hand clearance and rib recovery on a lined toile. [A0 pattern from the archived fit](bomber-pattern-a0.pdf) · [Matching SVG](bomber-pattern.svg) · [Live brown bomber A0](openai-brown-bomber-pattern.pdf) · [Live SVG](openai-brown-bomber-pattern.svg) · [Front and back](front-back-drawings.webp) · [Sewing guide](bomber-sewing-guide.webp) · [Browser receipt](openai-brown-bomber-browser.json)

## Intelligence and product checks

- OpenAI received 54 distinct briefs across the primary campaign and targeted retests. Thirty-seven produced exportable SVGs directly in the lab. Seven more named CAD foundations produced measured exports in Chromium after the enum decoder was corrected. The corpus includes unsupported constructions, failed attempts and revisions. Real OpenAI and Anthropic octopus revisions changed the printed contours while preserving the locked 304.8 mm height. [Briefs](inference-briefs.json) · [Initial outcomes](initial-sessions.json) · [Method retest](method-rerun-sessions.json) · [Decoder retest](decoder-rerun-sessions.json)
- The existing deterministic campaign passed 50 briefs, 68 exported runs and 2,640 parameter trials. A separate 15-case lab redrafted real OpenAI plans in Chromium and passed the existing print checks. Cases include knit and woven measured CAD foundations, a lined zipper pouch, a daypack, an original owl, a fitted cover and a bridal slip. These gates measure drafting and export behavior. The reference appearance and physical assembly need independent evaluation for each family.
- The live turtle and reference octopus could be drafted and printed. Live visual review still called out a head resembling a flipper on the turtle and an arm span and lower mantle that differed from the octopus reference. The candidate adds genuinely short limbs and reports review findings separately from solved seam geometry. [Turtle assembly](openai-turtle-review-sample.webp) · [Turtle review](turtle-visual-review.json) · [Reference octopus assembly](openai-octopus-reference-review-sample.webp) · [Octopus review](octopus-reference-visual-review.json)
- Anthropic produced three printable plans in its original run. Its fit-choice retry produced an 11-template brown bomber after the selected sample was sent alongside the original brief. Cloudflare’s 70B model returned an 11-template bomber under the same planning schema. Its turtle response contained conflicting underside fields. [Anthropic sessions](anthropic-sessions.json) · [Fit-choice retest](anthropic-retest-sessions.json) · [Cloudflare structured plans](cloudflare-70b-planning.jsonl)
- Browser checks covered mobile and desktop in light and dark, project save and restore, cancellation, a height-reduced keyboard viewport and photo consent. Keyboard checks used Chromium viewport simulation. [Phone intake](390-light-intake.webp) · [Phone keyboard](390-dark-keyboard-space.webp) · [Phone print](390-dark-export.webp) · [Desktop assembly](1440-light-assembly.webp) · [Desktop sewing guide](1440-dark-guide.webp) · [Landscape photo composer](landscape-photo-composer.webp)

## Other generated designs

These are browser projections and full-scale prints from OpenAI-authored plans. The owl’s draft needs clearer head and wing proportions. The button-front shirt view shows individual measured cuts because that CAD foundation has no sewn placement map in this implementation. The studio opens these foundations in 2D and bypasses assembled-object review.

| Case | Assembly | Printable pattern | Actual measurements |
| --- | --- | --- | --- |
| Lined zip pouch | [Preview](zippered-pouch.webp) | [A0 PDF](zippered-pouch-a0.pdf) | [Report](zippered-pouch-measurements.json) |
| Original owl | [Preview](original-owl.webp) | [A0 PDF](original-owl-a0.pdf) | [Report](original-owl-measurements.json) |
| Fitted cover | [Preview](fitted-cover.webp) | [A0 PDF](fitted-cover-a0.pdf) | [Report](fitted-cover-measurements.json) |
| Button-front shirt | [Preview](button-front-shirt.webp) | [A0 PDF](button-front-shirt-a0.pdf) | [Report](button-front-shirt-measurements.json) |

## References and use

The public Jalie Charlie material establishes a plausible inventory for a lined bomber. Its published tutorial explains how lining, rib trim and zipper assembly relate. The candidate’s cutting geometry is generated from measured curves, sleeve-cap walking and the seam graph. [Jalie Charlie](https://jalie.com/products/charlie-bomber-jacket-sewing-pattern) · [Lined Charlie tutorial](https://jalie.com/blogs/jalie-sewing-tutorials/how-to-make-a-lined-reversible-charlie-jacket)

The existing pinned FreeSewing packages supply the named foundations surfaced through planning. Seamly2D and Valentina provide examples of measured drafting systems. GarmentCode informed the separation between block parameters and construction edges. Mori and Igarashi’s Plushie research motivates checking the flattened and stuffed results together. External CAD and research code was used for comparison. The implementation uses the repository’s pinned FreeSewing engines and its own garment curves and flattening code. [FreeSewing design documentation](https://freesewing.eu/docs/) · [Seamly2D](https://github.com/FashionFreedom/Seamly2D) · [Valentina](https://gitlab.com/smart-pattern/valentina) · [GarmentCode](https://igl.ethz.ch/projects/garmentcode/) · [Plushie](https://doi.org/10.1145/1276377.1276433)

## Physical sewing protocol

1. Measure both axes of the 100 mm and 4-inch squares on a real printer. Check Letter and A4 page joins before cutting.
2. Sew a lined bomber in representative shell, lining and recoverable rib knit. Measure the hand, chest, sleeve and jacket length. Baste first and check reach, overhead movement, zipper alignment, cuff recovery, both pockets and turning through the sleeve-lining gap. Record fabric and any changes to the printed curves.
3. Sew the baby turtle and photo-based octopus. Photograph front, side and underside at a fixed scale. Measure stuffed height and span. Check that each limb can be turned, stuffed and aligned at its marked root and that the rounded head reads at normal viewing distance.
4. Sew the boxed lined pouch and soft daypack. Check zipper access, turning, finishes, pocket access and strap anchoring with a light load.
5. Sew the shirt, joggers and bridal slip in their intended fabric categories. Check the pattern balance and fit in motion.

Physical sewing is pending for these samples. [Release handoff](../../../handoffs/2026-12-03-sewing-engine-reconstruction.md)
