# Pattern Engine workspace

The app is a cutting table: controls and measurements beside real, dimensioned pattern pieces. Retain the existing plum/lavender identity, with a compact application layout and white pattern paper. No marketing landing page or concept illustrations in the work area.

## Tokens

- Font: system UI sans for legible measurement forms across platforms. Considered the inherited display serif, a bundled geometric sans and the system face; the system face gives native numerals, language coverage and no network requirement. Pattern labels use Helvetica in SVG and PDF.
- Text sizes: 12 px metadata, 13 px field labels, 14 px body/control, 16 px panel headings, 20 px project heading. Line height 1.5.
- Colors: ink #302b3b, muted #696174, accent #70516e, accent hover #5d405b, background #f1edf4, panel #ffffff, input #fcfaff, border #b7aebf, subtle separator #e6e0eb, selection #ece2ef, error ink #932e46, error surface #fff2f4, success ink #285a49.
- Spacing: 4, 8, 12, 16, 20, 24, 32 px. Controls 40 px minimum height, compact canvas tools 36 px. Mobile primary buttons 44 px minimum.
- Radii: fields 6 px, panels 8 px, overlays 12 px. Panels use separators rather than nested cards or shadows.
- Desktop: 56 px toolbar, 320 px settings, flexible canvas, 248 px pieces panel, 32 px status bar. Below 1100 px, pieces move under the canvas. Below 760 px, settings and canvas become vertical sections with sticky generation controls. Support 320 px widths.
- Motion: use the interaction kit. Down 80 ms, release 520 ms spring, hover 200 ms, focus 160 ms, state 260 ms. Focus ring uses accent. No idle animation. Reduced motion preserves color and focus feedback without travel.
- Canvas: the large neutral region contains only actual generated geometry. Zoom and selection never alter export scale. White paper remains white in every view.

## Behaviour

Measurements start blank. Design dimensions and style options have labelled editable defaults. There is no sample mode. The primary Generate PDF action validates, drafts the exact geometry, renders the pieces, exports a vector PDF and downloads it. Download links remain available after generation. Invalid fields get inline correction text; entered values remain intact. A failed export is never shown as a successful PDF. A new edit marks existing output as stale.

The browser and server share the same engine. A standalone HTML download embeds every dependency, so drafting and vector exports also run without a server or internet. No dynamic CDN imports. Projects save locally and can be exported/imported as JSON with a file picker, drag-and-drop and keyboard access. File drops outside the target must not navigate away. PDF exports yield between sheets and can be cancelled.

## Acceptance targets

Check 320, 375, 768, 1024, 1440 and 1920 px widths; zoom 75%, 100%, 150%; readable fields and visible primary actions; focus and reduced-motion behaviour. Exercise a soft toy, kimono, glove, complete sweatsuit, shirt, trousers and jacket using supplied test measurements. Inspect vector PDF dimensions, calibration geometry, cut and seam outlines, labels, tiling and a large multi-page document. Computational checks do not establish sewn fit.
