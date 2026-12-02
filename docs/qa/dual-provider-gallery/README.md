# Construction gallery · December 2, 2026

These five samples exercise the deterministic construction engine used by the studio. The octopus started with the local 12-inch brief. The bomber and bridal slip use locally authored construction proposals passed through the same compiler available to the online planners. The shark and blazer use explicit FreeSewing Hi and Jaeger foundation parameters. The two fitted garments and the tailored blazer use the documented reference block A. Each sample is a digital fitting study. No physical sewing or external-provider inference is claimed for this gallery.

| Project | Interactive studio and exported assembly | Printed sheet and enlarged detail | Full-scale pattern |
| --- | --- | --- | --- |
| 12-inch octopus with eight curved arms | [Studio screenshot](octopus-studio.png) · [Saved preview](octopus-assembly.png) | [Actual PDF](octopus-cutting.png) | [A0 PDF](octopus-a0.pdf) |
| Unlined separating-zip bomber with stand collar and elastic channels | [Studio screenshot](bomber-jacket-studio.png) · [Saved preview](bomber-jacket-assembly.png) | [Actual PDF](bomber-jacket-cutting.png) | [A0 PDF](bomber-jacket-a0.pdf) |
| Fitted flared bridal slip with narrow straps and a center-back zipper | [Studio screenshot](fitted-wedding-dress-studio.png) · [Saved preview](fitted-wedding-dress-assembly.png) | [Actual PDF](fitted-wedding-dress-cutting.png) | [A0 PDF](fitted-wedding-dress-a0.pdf) |
| Four-colour stuffed shark with a pieced mouth, felt tooth rows and paired fins | [Studio screenshot](four-colour-shark-studio.png) · [Saved preview](four-colour-shark-assembly.png) | [Actual PDF](four-colour-shark-cutting.png) | [A0 PDF](four-colour-shark-a0.pdf) |
| Two-button tailored blazer with lapels, canvas, lining, pockets and two-piece sleeves | [Studio screenshot](tailored-blazer-studio.png) · [Saved preview](tailored-blazer-assembly.png) | [Actual PDF](tailored-blazer-cutting.png) | [A0 PDF](tailored-blazer-a0.pdf) |

The downloadable PDF files contain the cutting patterns. Print on the indicated paper at 100%, then measure the calibration square. The images in the table are scaled previews. The print checker measured painted cut contours in each exported PDF and compared them with the vector cut path of its saved project. [Measurements and SHA-256 hashes](results.json)

The bomber and slip are sample constructions intended for a fitting toile. The slip has a fitted paneled body with a flared skirt and two shoulder straps. A structured corset bodice, inner boning, train and lace overlay require additional construction. Evaluate bust balance, armscye mobility, closure access and desired hem length with a maker before choosing fashion fabric. The octopus and shark need sewn, stuffed samples to measure the actual volume and review the turning and stuffing sequence.

The shark view uses its printed snout dart and registers the belly, tail and fin root seams. Its fullness, mouth opening and tooth positions are estimates. The blazer view registers its actual front, back, sides and sleeve caps. Its collar, lapel roll and lining turn still require a fitting and pressing study. The displayed fabric does not simulate drape, elastic recovery or stuffing pressure.

## Reproduce the evidence

From the repository root, install the locked npm dependencies and the campaign Python requirements. Build the case list and run the production drafting and export harness.

```sh
npx tsx scripts/gallery-baselines.ts /tmp/pattern-objects.json
npx tsx scripts/garment-sample-fixtures.ts /tmp/pattern-garments.json
node scripts/campaign.mjs --fixture-file /tmp/pattern-objects.json --skip-sweep --paper a0 --output /tmp/gallery-objects --reports /tmp/gallery-objects/reports
node scripts/campaign.mjs --fixture-file /tmp/pattern-garments.json --skip-sweep --paper a0 --output /tmp/gallery-garments --reports /tmp/gallery-garments/reports
```

Start the current app on a local port. The capture script reopens each saved project through the studio library and hides the floating controls so the camera view exposes the whole model. The packager verifies the project and screenshot hashes, packages the actual printed sheets with those images, and writes the downloadable five-project gallery PDF and ZIP.

```sh
python scripts/gallery-studio-captures.py http://127.0.0.1:3000 --campaign /tmp/gallery-objects --campaign /tmp/gallery-garments --out docs/qa/dual-provider-gallery
python scripts/gallery-package.py --campaign /tmp/gallery-objects --campaign /tmp/gallery-garments --out docs/qa/dual-provider-gallery --delivery /tmp/pattern-delivery
```
