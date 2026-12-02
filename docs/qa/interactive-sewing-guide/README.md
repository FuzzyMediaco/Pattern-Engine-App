# Interactive sewing guide · December 2, 2026

Open a project in Studio, choose **Tech Pack** and select **Follow one step at a time**. The guide reads the current size’s construction graph and uses the printed stitch and cut boundaries. Choose a step and, for a step with several joins, choose the seam. The two dots show corresponding positions measured from the registered start of each edge. Use the slider or play the seam walk. Each side shows its own length. For eased, gathered or stretched seams, the two distances can differ.

The diagram labels each fabric piece and its one-based physical copy number. A mirrored second cut is drawn reflected, a cut-on-fold template is identified as folded, and a registered embroidery line is shown once. Use **Inspect stitch edges** or **View whole pieces** to switch between the local detail and the full flat pieces. Both sides use one scale. The animation illustrates matching positions on the cutting pattern. Cloth motion, pressing and handling require a sewn sample.

Choose **Mark step complete** while working. The current operation and completed steps resume in the same browser after reopening the same project. A geometry or operation change creates separate progress. Changing instruction level preserves the underlying operation and its progress. Where the selected provider is connected, **Ask about this step** sends the question, applied skill level, current operation and selected seam with its registered fabric copies. An imported project and the deterministic guide work offline.

## Measured example

The hosted canvas mixer-cover project has a 160 × 110 mm contrast pocket. In step 3 the user chooses among the right pocket side, bottom and left side. The captured right side walks each piece’s 110 mm stitch path. The halfway marks on the independently measured gather regression correspond to 30 mm on the short edge and 45 mm on the long one. [Interactive pocket step](pocket-guide.webp) · [Original portable cover project](../live-provider-gallery/mixer-cover/project.json.gz) · [Regression tests](../../../tests/interactive-sewing-guide.test.ts)

The downloaded Tech Pack prints the main sidewall and contrast pocket, both identified as copy 1, and lists three seam pairs measuring 110/110, 160/160 and 110/110 mm. Page 5 includes the operation, diagram, seam lengths and instructions to leave the mouth free. Reserving space from the actual diagram and wrapped text reduced the same 20-step guide from 18 to 14 Letter pages, while keeping step 3 together. [Actual printed page](pocket-print-page.png) · [Complete 14-page PDF](canvas-cover-tech-pack.pdf)

Legacy projects without a registered seam use their saved operation diagram. The interface does not infer a sewing connection from similar-looking edges. Human checks remain necessary for bulk at pocket corners, needle handling, actual material ease and ease distribution between marks.
