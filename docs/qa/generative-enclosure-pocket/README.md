# Adding an external pocket to a fitted appliance cover

December 2, 2026. The two sample projects start with the same 380 × 270 × 240 mm canvas cover. A measured component adds a 160 × 110 mm finished patch pocket, with its mouth 30 mm below the upper seam and centered at 56% of the straight front wall's width. The patch has a double-turned mouth, three folded edges and contrasting fabric. Both examples were authored locally and passed through the same proposal compiler available to the online planners.

| Construction | Studio 3D view | Actual full-scale cutting files | Digital PDF measurements |
| --- | --- | --- | --- |
| Original two-piece cover | [Before](before-studio.png) | [A0](before-a0.pdf) · [SVG](before-pattern.svg) | [Measured dimensions](before-measurements.json) |
| Three-piece cover with pocket | [After](after-studio.png) | [A0](after-a0.pdf) · [SVG](after-pattern.svg) | [Measured dimensions](after-measurements.json) |

The measured pocket cutting outline is 180 × 140 mm. The extra cloth allows 10 mm at each side and the bottom, plus 20 mm at the mouth. Three printed registration lines on the sidewall measure 110, 160 and 110 mm. The construction sequence first turns and stitches the mouth, then fixes the pocket to the flat band, and finally closes the sidewall. [Actual instructions PDF](after-instructions.pdf)

The top and sidewall retain their original cut outlines. Moving the pocket changes its host marks and assembly location. In the regression, widening the opening by 30 mm changes the cut piece while retaining the cover dimensions. Attachments that crowd a corner, hem or top seam are blocked. An ellipse has no straight front sidewall for this pocket. Final fit on the appliance, utility of the opening, fabric sag and upper-corner strength still need a physical sample.

Reproduce the exports from repository root with the following command. [Input construction specifications](fixtures.json)

```sh
npm run campaign -- --fixture-file docs/qa/generative-enclosure-pocket/fixtures.json --skip-sweep --strict --paper a0 --output /tmp/pocket-campaign --reports /tmp/pocket-campaign/reports
```
