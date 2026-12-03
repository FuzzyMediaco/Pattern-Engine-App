# Open sewing CAD evaluation

## Frozen briefs

The 60 briefs in [briefs.json](./briefs.json) cover ten construction families. Two independent sessions of Claude Sonnet selected the briefs, sizes, critical criteria and revisions before seeing the implementation. The cases include both unfamiliar silhouettes and ordinary projects that require reusable sewing operations outside the catalog. The corpus is a deliberately demanding first evaluation. A failure may identify a missing drafting operation, a model error or a failure of the test environment. Each still counts against the 54 of 60 release target.

A complete pass requires the requested functional features, validated physical pieces and seams, measurable export accuracy, a revision reflected in geometry, and independent visual and construction review. A proposal, a conforming JSON response or a cut outline alone is insufficient evidence. Lost calls and unclear previews count as unverified. Physical sewing is a separate test.

The real runs span several candidate commits as provider and geometry errors were fixed. Input descriptions are retained in every case. The supplied image set covers a subset, so a text-only run of a case marked photo, sketch or multi-view does not verify that modality. The evaluator that picked the cases did not grade them.

All 60 projects were attempted. The final recorded outcomes were 55 unsupported designs and five clarifications. None met the complete acceptance gate or yielded a cut export. Nine briefs used a reference image through the Worker. Median recorded attempt time was about 71 seconds. The external QA receipts estimate $8.22 in token charges across the assessment and supplemental examples. A further $6.17 remained reserved for requests without usable receipts. The two Cloudflare probes used approximately 278 neurons. [Per-case outcomes and cost estimates](./results.json)

## Demonstrated design and revision

OpenAI generated an original two-skin padded body with two hollow tapered attachments and a purple reverse, using the CAD commands. It revised the same program in response to a request to shorten the extensions. Each extension changed from 155 mm to 120 mm long. The body remained 270 × 180 mm, both root banks remained 62 mm, and the original 75 mm opening remained. The existing geometry checks measured 20 passing seam links with a 0 mm maximum discrepancy in both drafts. The A4 page count went from 9 to 7. [Draft measurements](./examples/revision-measurements.json)

| Evidence | Original | Revision |
| --- | --- | --- |
| 3D assembly | [Front](./examples/twinleaf-original-assembly.webp) · [Reverse](./examples/twinleaf-original-reverse.webp) | [Front](./examples/twinleaf-revision-assembly.webp) |
| Files | [A4 PDF](./examples/twinleaf-original.pdf) · [SVG](./examples/twinleaf-original.svg) | [A4 PDF](./examples/twinleaf-revision.pdf) · [SVG](./examples/twinleaf-revision.svg) |
| Project | [Compressed studio JSON](./examples/twinleaf-original.json.gz) | [Compressed studio JSON](./examples/twinleaf-revision.json.gz) |

Claude reviewed the actual assembly captures independently and gave a partial verdict. It identified distinct leaves, the purple reverse and the measured shortening. The body still looked flat, and the preview views did not establish that the roots sew and turn cleanly. The construction graph checks the matched root banks and the measured opening, while physical assembly and the exterior loft remain unverified. [Full review](./examples/independent-visual-review.json)

A second OpenAI brief requested a 280 × 180 × 70 mm beveled case from two differently colored wraps meeting at a middle seam. The first live attempt exposed a compiler defect where the zipper could not use a wrap's measured wall edges. The repaired compiler accepted an existing program without edits to its geometry, producing four cut templates and a 180 mm zipper on the joined rims. [Replay SVG](./examples/split-shell.svg) · [Replay measurements](./examples/split-shell-measurements.json)

A fresh run then generated the case through the Worker and rounded its corner in response to a revision. Both drafts contain four pieces, retain the exact envelope and zip length, and pass the A4 PDF scale checks. This supplemental brief is outside the scored corpus and awaits physical sewing and independent visual review. [Original assembly](./examples/split-original-assembly.webp) · [Revised assembly](./examples/split-revision-assembly.webp) · [Original A4](./examples/split-original.pdf) · [Revised A4](./examples/split-revision.pdf) · [Measured exports](./examples/split-live-measurements.json)

Desktop Chromium and phone-sized Chromium and Firefox exercised imported patterns, assembly and A4 download through the signed-in test fixture. A saved and reopened project exported the same SVG. The manually authored asymmetric shell also passed the physical-scale vector checks in Letter, A4 and A0 before and after a contour change. The measured PDF check reads cut/stitch paths and both physical calibration squares from the actual document. [Phone dark](./examples/twinleaf-phone-dark.webp) · [Browser results](./examples/browser-results.json) · [Save and reopen](./examples/save-reopen.json) · [Export measurements](./examples/measured-exports.json)

## Reference provenance

Fixture images are design evidence. They are not tracing inputs or claimed source patterns. The JPEGs were resized to the studio's 512-pixel input limit. The images in 14, 26, 38, 51, 54 and 59 are original schematic sketches created from the frozen briefs. The views in 59 are combined in one reference image.

- 04 uses *Adidas Helionic Down vest* by Adenosine Triphosphate, CC BY-SA 4.0. [Source and license](https://commons.wikimedia.org/wiki/File:Adidas_Helionic_Down_vest.jpg)
- 21 uses *Totebag* by Duphyc, CC BY-SA 4.0. The photograph provides a related fabric-bag reference. [Source and license](https://commons.wikimedia.org/wiki/File:Totebag.jpg)
- 52 uses *Tea cosy*, collection of Auckland War Memorial Museum Tāmaki Paenga Hira, CC BY 4.0. The photograph provides a related cover reference. [Source and license](https://commons.wikimedia.org/wiki/File:Tea_cosy_(AM_16841-3).jpg)

## Drafting research

The CAD path keeps exact flat curves and joins separate from the assembled pose. Measured garments still use known blocks where those blocks actually support the brief. This is consistent with component-oriented fit and construction libraries. The existing developed loft remains a tool for selected shapes, while unconstrained mesh flattening still needs segmentation and distortion limits. No designs or source implementations were copied from these references. [GarmentCode](https://igl.ethz.ch/projects/garmentcode/) · [FreeSewing](https://freesewing.eu/docs/) · [Plushie](https://doi.org/10.1145/1276377.1276433) · [CGAL surface parameterization](https://cgal.geometryfactory.com/CGAL/doc/main/Surface_mesh_parameterization/index.html)
