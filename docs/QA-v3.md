# Pattern Engine 3 verification

## Automated checks

`npm run build` and `npm test`: 15 passing tests. The checks cover all 17 exposed construction types, three different measured bodies for advanced garments, missing and non-finite inputs, option bounds, resolved jacket cutting labels, mirrored shell/lining backs and canvas cutting notes, matching kimono shoulder seams, seam-allowance effects, real tile coverage and overlap, Letter/A4/A0/full-size PDFs, large jacket export, cancellation, HTTP API content and field corrections, standalone code placement/syntax, unique interface IDs and an embedded engine PDF export with network access disabled.

The browser bundle and Worker build from the same source modules. No generated personal patterns are committed.

## PDF and runtime evidence

- Live browser generated and downloaded a 61-page kimono PDF.
- Live Cloudflare API generated an 82-page tailored-jacket PDF containing 17 pieces and 71 pattern sheets on the tested release candidate. Guide-page counts can change when the booklet is updated.
- The phone-width application generated a 12-page soft-toy PDF and displayed its real calculated pieces and download links.
- PDF media boxes were checked for Letter, A4, A0 and variable full-size sheets.
- The calibration page's rectangle is exactly 283.464567 PDF points on each side, equal to 100 mm.
- A measured 100 x 150 mm rectangular seam line with 10 mm allowance produced a 120 mm outer cut width. Raster verification at 254 dpi (10 pixels/mm) measured the expected 1,200-pixel span.
- Cover, sewing guide, tote tile, tailored-jacket piece and glove sheet were rendered and visually inspected. Black-filled vector shapes caused by unsupported CSS were fixed. Glove finger gaps and narrow seam allowance were corrected before release.

## Interface checks

Live browser tested the generation action, calculated piece display, standalone-app download, local project save and reopen. An iframe viewport fixture checked 320, 375, 768, 1024, 1440 and 1920 CSS-pixel widths. The main generation controls remained inside the viewport and the application had no horizontal page overflow at those widths. Width/reflow checks also used 75%, 100% and 150% scaling equivalents. The fixture is excluded from production builds.

The previous marketing layout is replaced by controls, a real vector canvas and a piece list. There is no sample-mode switch. Measurement fields start blank; project dimensions and style settings have explicit defaults. Inline input errors preserve entered work. The pressing/focus interaction system includes a reduced-motion variant; the standalone motion-probe utility and a full screen-reader audit were not run.

## Limits of verification

The managed test browser blocks file:// navigation. The standalone HTML was downloaded, its embedded code and boot order validated, and its embedded drafting/PDF pipeline executed with network access disabled. Direct local-file launch in an end-user browser remains unverified here. No security-policy workaround was attempted.

No physical printing, sewing, fit trial, fabric-behaviour test or arbitrary free-form garment reconstruction was performed. Computational geometry and correct print units do not guarantee sewn fit. The implemented construction types and custom-piece editor define the supported scope. Docker configuration is supplied; a Docker image was not built in this session.
