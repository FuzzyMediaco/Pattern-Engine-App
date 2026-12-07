# Compiled sewing CAD evidence · 2026-12-03

These two samples exercise the same CAD operations on different geometry. They were drafted from authored fixture programs in `scripts/cad-kernel-fixtures.ts`. The CAD controls the registered outlines, physical copies, seam stations, cutting files, sewing sequence and preview. Physical sewing and independent release review are pending. [Handoff](../../../../handoffs/2026-12-03-cad-kernel-construction-and-verification.md)

| Sample | Drafted construction | Actual studio views | Cutting files |
| --- | --- | --- | --- |
| Curved shell | Two rounded 220 × 150 mm faces, a 55 mm sidewall, a measured rim zipper and a 110 mm faced zipper pocket | [Desktop assembly](curved-shell-assembly.png) · [Export dialog](curved-shell-export.png) | [A0 PDF](curved-shell-a0.pdf) · [SVG](curved-shell.svg) · [Sewing guide](curved-shell-sewing-guide.pdf) |
| Asymmetric loft | Eight developed panels, two measured caps, offset cross-sections and a 40 mm turning gap | [Phone assembly](asymmetric-loft-assembly.png) · [Export dialog](asymmetric-loft-export.png) | [A0 PDF](asymmetric-loft-a0.pdf) · [SVG](asymmetric-loft.svg) · [Sewing guide](asymmetric-loft-sewing-guide.pdf) |

The new shell and loft PDFs passed actual-size checks in Letter, A4 and A0. The largest measured contour difference was 0.125 mm and the largest raster cut-extent error was 0.130 mm. Both A0 examples use one sheet. The A4 files used nine and ten pages, including the cover. Portrait tiling still has room for improvement on smaller projects. Two existing organizer fixtures brought the measured total to twelve PDFs. The two desktop browser flows exported identical SVGs after save and reopen. [Per-piece measurements and file hashes](verification.json)

Ten local runs per new fixture measured median drafting and CPU assembly times of 17 ms and 40 ms for the shell and 11 ms and 15 ms for the loft. These samples measure deterministic drafting and seam placement. Live generation latency includes separate model calls. [Local performance measurements](performance.json)

## Live inference and revision

The original 60-case rerun produced zero verified cutting exports. After the audit and intake fixes, an OpenAI retest of two known cases produced one complete draft and a verified geometric revision. The cap brief still failed seam-length validation. The fresh blinded release evaluation remains pending. [Inference outcomes and cost](inference-results.json)

The live revision changed the napkin’s finished square from 457.2 mm to 406.4 mm and its actual A0 cutting square from 558.8 mm to 508.0 mm. Both exports retain two 25.4 mm turns and one 25.4 mm finished tag per napkin. The print reader measured 558.801 mm and 508.001 mm across the two cut squares. [Original A0 PDF](live-miter-original-a0.pdf) · [Revised A0 PDF](live-miter-revision-a0.pdf) · [Original SVG](live-miter-original.svg) · [Revised SVG](live-miter-revision.svg)
