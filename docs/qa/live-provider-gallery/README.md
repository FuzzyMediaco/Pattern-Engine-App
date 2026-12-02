# Live AI sewing gallery · December 2, 2026

Claude Sonnet 5.5 generated these six projects through the Studio. All six preserved the dimensions specified in their briefs and passed digital print checks. Claude’s separate visual review passed five of the six. The octopus still needs work. The images below come from the actual assembly viewer. No one has sewn these samples.

[See the five requested assemblies and their cutting sheets together](five-patterns.webp). The mixer cover is a sixth project used to test adding and revising a component.

| Project | Actual Studio preview | Printable cutting files | Unique shapes / fabric cuts | A0 pages | Visual review |
| --- | --- | --- | ---: | ---: | --- |
| Tan stuffed octopus | [Assembly](octopus/assembly.png) · [Full screen](octopus/studio.png) | [A0 PDF](octopus/pattern-a0.pdf) · [SVG](octopus/pattern.svg) | 26 / 26 | 2 | [Needs work](octopus/receipt.json) |
| Olive zip bomber toile | [Assembly](bomber/assembly.png) · [Full screen](bomber/studio.png) | [A0 PDF](bomber/pattern-a0.pdf) · [SVG](bomber/pattern.svg) | 29 / 29 | 6 | [Passed](bomber/receipt.json) |
| Fitted bridal slip toile | [Assembly](wedding-dress/assembly.png) · [Full screen](wedding-dress/studio.png) | [A0 PDF](wedding-dress/pattern-a0.pdf) · [SVG](wedding-dress/pattern.svg) | 14 / 14 | 5 | [Passed](wedding-dress/receipt.json) |
| Four-colour stuffed shark | [Assembly](shark/assembly.png) · [Full screen](shark/studio.png) | [A0 PDF](shark/pattern-a0.pdf) · [SVG](shark/pattern.svg) | 9 / 14 | 3 | [Passed](shark/receipt.json) |
| Tailored two-button blazer toile | [Assembly](blazer/assembly.png) · [Full screen](blazer/studio.png) | [A0 PDF](blazer/pattern-a0.pdf) · [SVG](blazer/pattern.svg) | 23 / 39 | 6 | [Passed](blazer/receipt.json) |
| Mixer cover with patch pocket | [Assembly](mixer-cover/assembly.png) · [Full screen](mixer-cover/studio.png) | [A0 PDF](mixer-cover/pattern-a0.pdf) · [SVG](mixer-cover/pattern.svg) | 3 / 3 | 2 | [Passed](mixer-cover/receipt.json) |

## What the images show

- **Octopus.** The stuffed mantle, two eyes and curved tapered arms are identifiable. The mantle still looks like an egg with a clipped crown. The arms sit low, and the underside fabric barely reads in the front view. Eight arms and the specified 304.8 mm height survive the draft. Sew a sample to check arm-root construction, turning, stuffing access and finished height before cutting plush.
- **Bomber.** The separating zipper runs to a low stand collar. Gathering shows at both cuffs and the hem. The shell and sleeves look angular at the shoulders. The 580 mm sample is unlined. Check reach, arm lift, elastic recovery and wearable ease on its intended body. The preview’s gathered pose approximates contraction.
- **Bridal slip.** A fitted torso opens into a flared floor-length skirt under two narrow straps. An invisible zipper occupies approximately 450 mm in the back seam. The pale material and frontal view make several seam lines hard to see. A 1,450 mm shoulder-to-hem sample needs a toile to check bust projection, strap position, movement and hem balance with the intended shoes.
- **Shark.** The swept fins, tail, pale underside and mouth establish the silhouette. This run uses the supported FreeSewing Hi foundation at 88%. Sew the narrow fins and tail and verify that the body can turn through the planned 83 mm opening.
- **Blazer.** Two front buttons and a left breast welt are now registered on the shell. The long sleeves and notched lapels are clear. The dark hip patch pockets are hard to see, and pale facing still shows along parts of the edges. The earlier version failed the visual check because the buttons and welt were unclear. [Previous Studio capture](previous-blazer/assembly.png) · [Previous review](previous-blazer/receipt.json) This run uses the supported FreeSewing Jaeger foundation. Check roll line, welt construction, button placement, sleeve pitch and lining clearance in a toile.
- **Mixer cover.** The 380 × 270 × 240 mm open-bottom cover has a contrasting patch centered on the front wall. The picture shows the location clearly. Check actual appliance clearance, pocket handling and corner turnability in the intended canvas.

These observations come from inspecting the saved images alongside the model receipts. The gallery contains one provider’s text-driven results. OpenAI returned a billing quota error during these trials. A separate consented synthetic-photo trial kept the octopus context and produced a draft whose appearance still needed work. Photos supplied by the owner are private and excluded. [Synthetic reference trial](photo-intake/receipt.json) · [Its Studio result](photo-intake/studio.png)

## Revisions with matching exports

- **Octopus.** A separate recorded session asked for thicker arms and a rounder mantle. All eight arm profiles and the body’s cross-sections changed. The confirmed height stayed 304.8 mm and the outer body dimensions stayed locked. The revised render still shows an angular mantle and slim arms, so its visual review remains open. [Before and after](revision-octopus/before-after.webp) · [Original A0](revision-octopus/before/pattern-a0.pdf) · [Revised A0](revision-octopus/after/pattern-a0.pdf) · [Measured changes and review](revision-octopus/after/receipt.json)
- **Mixer cover.** The pocket widened from 160 to 190 mm. Its 110 mm height and 30 mm top inset stayed fixed. The pocket contour and SVG changed while the cover remained 380 × 270 × 240 mm. The reviewer could see the 190 mm result but lacked the before measurement and withheld a pass. [Before and after](revision-pocket/before-after.webp) · [Original A0](revision-pocket/before/pattern-a0.pdf) · [Revised A0](revision-pocket/after/pattern-a0.pdf) · [Measured changes and review](revision-pocket/after/receipt.json)

A separate live upright-arm octopus trial generated 42 cutting shapes, including eight four-panel arms. Its PDF matched its draft, but the supplied 12-inch height became 305 mm instead of 304.8 mm. The image review also found thin, splayed limbs and an egg-shaped crown. It failed both the locked-height and appearance checks and is excluded from the six measured samples above. Replaying that paid proposal locally with the corrected proportions changed all 42 cutting outlines. The replay retained 304.8 mm height, increased estimated arm diameter from about 57 to 76.2 mm and turned the tips toward the body. [Controlled Studio comparison](../assembly-material-review/octopus-proportions.webp) · [Both exported SVGs](../assembly-material-review/octopus-comparison-svg.zip)

## Inference cost for the displayed designs

The measured Anthropic charges include intake, design, any correction calls and visual review for each run at standard API token rates. They exclude hosting, earlier unsuccessful experiments and physical sampling. The primary six cost $0.238818 in total (about four cents each). Costs vary with inputs, model and number of review calls.

| Design | Provider calls | USD |
| --- | ---: | ---: |
| Octopus | 4 | 0.067600 |
| Bomber | 3 | 0.032736 |
| Bridal slip | 4 | 0.040996 |
| Shark | 3 | 0.029934 |
| Revised blazer with registered buttons and welt | 3 | 0.035708 |
| Pocketed cover | 3 | 0.031844 |

[Measured input and output tokens, costs and calls per trial](costs.json)

## Print evidence

The six original projects contain 104 unique shapes and 125 physical cuts across 24 A0 pages. Each export was checked by reconstructing its actual painted vector lines in millimetres, rasterizing the cutting marks at 8 pixels/mm and comparing with the project’s independently evaluated outline. Across the six exports the largest vector width or height difference was 0.002 mm. The largest raster centerline width or height difference was 0.267 mm. These figures describe the digital files. Print at 100% and measure the calibration square with a ruler before cutting fabric.

Each project folder contains an unretouched full Studio capture, a crop of its assembly, a full cutting-sheet image rendered from the PDF and a cut-line detail. Each folder also includes the independent per-piece print measurements and the original compressed portable project. Decompress the file to JSON and import it into Studio to examine the seams or turn the assembly. [Bomber print measurements](bomber/pdf-measurements.json) · [Original bomber project](bomber/project.json.gz)

The offline HTML was also opened in Chromium with networking disabled. Each featured portable project was imported through the Library, opened in the 3D viewer and re-exported as A0 PDF and SVG. The regenerated cutting path commands were compared with those in each published SVG. Run `python scripts/check-provider-gallery-import.py dist/Pattern-Engine.html` to repeat the check. [Browser results](offline-gallery-imports.json)

The manifest records SHA-256 checksums for the original projects, PDFs, SVGs and full screenshots. [Evidence manifest](results.json) · [Gallery packaging script](../../../scripts/package-provider-gallery.py)
