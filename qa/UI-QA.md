# Browser UI QA

Date: 2026-11-16. Tested the running FastAPI app in cloud Chromium at a desktop viewport and a 388 CSS-pixel viewport (a narrowed window at 125% zoom). These are observed browser results, not an assertion of compatibility with every browser or assistive technology.

## Completed in the browser

- The home screen renders Pattern Engine branding, muted blush/mauve glass panels, garment illustrations, four creation routes and floating navigation.
- Completed all nine quiz steps. Accessories produces category-specific choices. Choosing unsupported Hats produces an explicit unsupported notice plus three distinct working tote alternatives. Choosing the everyday tote carries its dimensions, instruction level and inspiration notes into the workspace.
- Generated and downloaded an actual A4 tote PDF from centimeter inputs. The downloaded file was independently parsed: ten pages and the entered title `Browser QA tote` on the cover.
- Confirmed the inch-to-centimeter change from a 14-inch tote width to 35.56 cm; fabric width remains 44 inches. Missing garment measurements produce explicit errors. Sample values require an explicit checkbox and appear as SAMPLE in generated output.
- Generated a sample gathered skirt without pockets at instruction level 9. The result correctly identifies a rectangle cutting plan, with no tiled pieces or scale-check page.
- Changing the circle builder from full to half changes the displayed SVG illustration and transfers the half-circle option to the measurement workspace.
- The reference workflow transfers preserve/change notes and a manually chosen tote draft. It explicitly says the image is not analyzed and cannot determine measurements.
- The offline chat rejects a jacket request as unsupported and provides useful print instructions, including the rectangle-only exceptions.
- Studio save, reload persistence, rename, export and delete were exercised. A real exported backup was restored through **Paste backup JSON**, then opened with its 35.56 cm width and A4 setting intact. Malformed pasted JSON produced an inline error without importing a project.
- Home, measurement workspace and chat were checked at 388 CSS pixels. Their document/body widths matched, with no horizontal overflow. Key controls, labels and floating navigation remained readable. Desktop and mobile screenshots were inspected internally; screenshots are not included in this source distribution.
- No app-origin JavaScript errors were observed in the checked normal workflows. Browser-extension metadata errors were excluded from the application result.

## Actual Miette integration follow-up

After the owner supplied the original HTML, it was opened locally and visually compared with the combined app. The original and combined home, builder, and three-tab workspace were inspected in Chromium. The combined app now retains the original 440-pixel studio frame, blush/mauve translucent surfaces, sans-serif headings with italic accents, arched illustration, and inset floating navigation, while keeping Pattern Engine branding and actual supported drafts.

The following were exercised again after integration:

- Opened the appearance dialog and toggled calmer solid surfaces. Selected the Oat illustration color, saved a tote, reloaded, and confirmed the color and settings were retained in the project.
- Changed a tote width to 16 inches, switched to centimeters, selected A4, and confirmed 40.64 cm survived save/reload. The real Pieces tab returned the calculated Bag Body outline, two 4-by-27-inch straps, the fabric amount, and explicit screen-scale/marking limitations.
- Read the actual construction plan at engine level 3, switched to Expert (engine level 9), and recalculated. The draft remained 16 by 15 by 4 inches; the expert version removed beginner preparation, vocabulary, and explanatory tips. Changing the level cleared stale preview data.
- Edited a saved project's notes and saved again. Studio still contained one entry for that project; it offered separate Update current project and Save a copy controls. Copy semantics are additionally covered by logic tests.
- Generated and downloaded the actual A4 PDF through the restored interface. Independent parsing confirmed 10 A4 pages, title `Miette integration QA`, engine level 9, and the 16-inch tote width. Booklet pages 1–3 and print-check/page-map page 4 were rendered with system Poppler and inspected: text, cutting diagram, checks and scale square were legible with no clipping observed.
- Checked the home and workspace at a 400 CSS-pixel viewport. Body, main and main scroll widths were all 400 pixels: no horizontal overflow. Navigation and main controls remained usable. Set the circle silhouette to Half, used Reset this shape, and confirmed Full circle returned. Attempting a preview without required body measurements produced the explicit waist/hip/length errors.
- No app-origin JavaScript errors were observed in these follow-up flows. The final app tab was kept available for review.

Shape selection was exercised by tapping; pointer drag/drop, real photo-file selection, and native JSON-file import still require a target-browser check. Their handlers and input boundaries were reviewed, but this report does not claim an end-to-end file/drop result. The review also reproduced and verified the mixed browser-Back/app-Back fix through a state regression test. Physical sewing, printer calibration, Safari, and real mobile-device testing remain outside this environment.

## File picker limitation

The cloud browser's file-chooser integration stalled and did not deliver a selected file to the app during attempted native-file import. The native chooser opened, but a complete file-input round trip could not be verified in this harness. File import parsing and validation are covered by the supplied logic tests, and the alternate paste import was verified end to end. **Actual photo-file selection/preview/removal and native JSON-file import should be rechecked on the target browser.** Reference planning and local-image handling code were reviewed; a photo preview success is not claimed here.

## Further release checks

Repeat the checklist in `docs/QA.md` on the deployment target, including Safari/mobile device testing, native file selection, keyboard-only workflows, reduced motion, a physical printer scale check and an actual sewn sample. Docker image execution was not available in this build environment. No live deployment took place.
