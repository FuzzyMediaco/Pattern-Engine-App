# Studio screenshots and interaction checks

A maker described a cotton-canvas boxed tote, reviewed its dimensions in centimetres, and drafted it in the production web app. The test used a 30 cm width, 33 cm height, 9 cm depth and 10 mm seam allowance. The following captures use Chromium at 390 × 844 and 1440 × 900 CSS pixels, with the device preference set to the indicated theme.

| Screen | Phone, light | Phone, dark | Desktop, light | Desktop, dark |
| --- | --- | --- | --- | --- |
| Start a project | [390 px](390-light-intake.webp) | [390 px](390-dark-intake.webp) | [1440 px](1440-light-intake.webp) | [1440 px](1440-dark-intake.webp) |
| Choose a construction | [390 px](390-light-choose.webp) | [390 px](390-dark-choose.webp) | [1440 px](1440-light-choose.webp) | [1440 px](1440-dark-choose.webp) |
| Measurements and illustrated help | [390 px](390-light-measure.webp) | [390 px](390-dark-measure.webp) | [1440 px](1440-light-measure.webp) | [1440 px](1440-dark-measure.webp) |
| Full-size pattern sheet and controls | [390 px](390-light-pieces.webp) | [390 px](390-dark-pieces.webp) | [1440 px](1440-light-pieces.webp) | [1440 px](1440-dark-pieces.webp) |
| Approximate assembly | [390 px](390-light-assembly.webp) | [390 px](390-dark-assembly.webp) | [1440 px](1440-light-assembly.webp) | [1440 px](1440-dark-assembly.webp) |
| Materials and instruction level | [390 px](390-light-guide.webp) | [390 px](390-dark-guide.webp) | [1440 px](1440-light-guide.webp) | [1440 px](1440-dark-guide.webp) |
| Illustrated sewing steps | [390 px](390-light-steps.webp) | [390 px](390-dark-steps.webp) | [1440 px](1440-light-steps.webp) | [1440 px](1440-dark-steps.webp) |
| Saved project library | [390 px](390-light-library.webp) | [390 px](390-dark-library.webp) | [1440 px](1440-light-library.webp) | [1440 px](1440-dark-library.webp) |
| Compare pattern geometry | [390 px](390-light-compare.webp) | [390 px](390-dark-compare.webp) | [1440 px](1440-light-compare.webp) | [1440 px](1440-dark-compare.webp) |

The **Print PDF** download for this tote contains 14 US Letter pages. Page 1 shows the printing settings, 100 mm and 4 inch calibration squares, and a map of the 13 occupied tiles. Page 2 is the first tile and includes registration marks and the marking key. Larger patterns can place the map on one or more separate pages after calibration and before the tiles. These captures come directly from the exported PDF. Measure the printed squares with a ruler and sew a sample to check the physical result.

[Calibration and page map](print-calibration.webp) · [First occupied tile](print-tile.webp)

## Interaction checks

- Used the keyboard to reach the skip link and change the instruction slider. Tab remained in the project chooser while it was open. Escape closed it.
- Entered an 80 inch waist in the gathered-skirt form. The suggested correction set it to 80 cm, and changing the display unit retained exactly 800 mm.
- Switched a finished tote from level 4 to levels 1 and 10. The two exported project files had different instruction text and identical piece and construction-graph JSON.
- Imported an older project missing its construction graph. The studio displayed the reason, disabled SVG, pattern PDF and sewing-guide PDF, and kept the project JSON available. [Blocked export on a phone](390-dark-blocked.webp)
- Verified the light and dark header wordmarks, and compared the public favicon, iOS and three PWA icons byte for byte with the approved artwork. Reduced-motion mode was active for these captures.
- The main muted-text and primary-button pairs meet 4.5:1 in both themes. Muted text on the tinted control background measured 5.48:1 in light and 6.97:1 in dark. White text on the primary button measured 6.29:1 in light and 6.00:1 in dark.
- The initial studio had no horizontal overflow at 390, 768 or 1440 px. Each measured visible button, link, select, summary, range input and composer target on that screen was at least 44 × 44 CSS pixels. At 1440 × 900 the measurement workspace stayed 712 px high as the longer form scrolled inside it.
