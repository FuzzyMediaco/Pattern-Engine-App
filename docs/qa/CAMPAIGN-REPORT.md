# Pattern Engine sewing-pattern quality campaign

**50 of 50 briefs passed the automated construction and export checks. 50 of 50 passed the reference comparison.** No physical samples were sewn during this campaign.

| Measure | Original offline branch | Campaign build |
| --- | ---: | ---: |
| Briefs passing every automated gate | 0 / 50 | 50 / 50 |
| Briefs meeting the reference gate for every tested body | 0 / 50 | 50 / 50 |
| Mean primary-brief reference score out of 3 | 1.203 | 2.637 |
| Mean reference score across all 68 body and object runs | 1.277 | 2.657 |
| Parameter trials passing the complete construction gate | 0 / 2,640 | 2,640 / 2,640 |
| Determinism mismatches in repeated trials | 0 / 44 | 0 / 66 |

## What was measured

The harness ran the same TypeScript drafting, assembly and exporting functions as the studio in Chromium with its network disabled. The 50 fixed briefs exercised 31 constructions. Variants are identified below. Repeating the 18 garment briefs on a second independent adult body produced 68 draft attempts per revision. Levels 1, 4, 7 and 10 were compared on identical projects. The 68 final sewing guides contain 534 PDF pages, with extractable text on every page. A separate offline UI test switched through all ten levels on the same tote and preserved its geometry. The parameter sweep covered the same families plus the two-garment tracksuit and custom panels. [Reproduction instructions](CAMPAIGN-METHOD.md) · [Body measurements (lengths in millimetres, shoulder slope in degrees)](campaign-bodies.json)

The release application source is [`91aee97f6104`](https://github.com/FuzzyMediaco/Pattern-Engine-App/commit/91aee97f6104dc908071b6b4962c917c2036feaa). The immutable baseline was `f0c3b8c71f8a9149797be3db1b2f3c087f34a818`. Its brief results were 37 failed, 13 unresolved. It produced all four output formats for 37 of the 50 briefs and 55 of the 68 individual attempts. The old one-inch and 50 mm squares could print at their intended sizes while still failing this campaign's two new calibration targets. Each record retains the source measurements. [Before](campaign-before.json) · [After](campaign-after.json) · [Machine-readable comparison](campaign-results.json)

Across the passing after files, 68 tiled PDFs contained 339 measured template occurrences. The largest bounding-box error measured on reassembled raster ink was **0.275 mm**. The largest measured scale-square error across both axes was **0.008 mm**. The limits were 0.5 mm on every template and 0.25 mm on the 100 mm and 101.6 mm squares. The inspector used independently rendered PDF ink and tile registration to check the exported contours. Testing included altered files with missing or obscured ink. A home printer, paper feed and viewer can still introduce scaling.

## Published references and scoring

The owner’s Drive index identified 105 source PDFs comprising 1,171 pages. All 105 public downloads matched the listed SHA-256 values. The 50 briefs used 37 distinct numbered corpus PDFs and 49 distinct primary public-pattern URLs. The two gathered-skirt variants share one public design. If the design families differ, the comparison notes explain why—for example, an eight-legged spider offers evidence for limb attachment, while an external octopus gives a closer match for the rest of the toy. C45 distinguishes the upstream FreeSewing Hi design notes from an independent published stuffed-shark comparison and the private-corpus shark. No publisher outlines, templates, diagrams or photographs are distributed in this repository or archive. [Corpus check](corpus-verification.json) · [Derived reference observations and public links](reference-observations.json)

Each score string below follows **inventory / proportions / allowances / markings / instructions / print usability**. A 0 records a missing output or blocked comparison, 1 an incomplete or failed result, 2 a useful comparison with stated limitations, and 3 a comparison supported by digital verification. Each brief needs six nonzero scores and a mean of at least 2.5. For garments the second body must also qualify. The per-brief records contain 145 independently comparable lengths across 50 primary and 18 alternate drafts, plus the chart basis and normalized ratios where available. Five primary briefs earned a full proportions score. The remaining 45 earned partial credit. When a comparable dimension was unavailable, the comparison records structural evidence and limits the proportions score. For example, a coiled snake measurement cannot verify the length of a flat shell, and a glove’s overall length cannot verify finger width. Text-detected markings in a publisher PDF are positive evidence only. [Detailed scores](reference-scores.json)

| Brief | Body or width × height × depth (mm) | Fabric · skill | Drive ref | Before scores | After scores | Automated |
| --- | --- | --- | --- | --- | --- | --- |
| C01 Crew-neck jersey T-shirt | A + B | Cotton jersey · 1 | PE002 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C02 Rib-neck crew sweatshirt | A + B | Loopback sweatshirt knit · 4 | PE003 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C03 Pullover hoodie | A + B | Sweatshirt fleece · 7 | PE004 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C04 Collared button-down shirt | A + B | Cotton poplin · 10 | PE025 | 2/1/2/1/1/1 | 3/2/2/3/3/3 | passed |
| C05 Two-button tailored jacket | A + B | Wool suiting · 1 | PE016 | 2/1/2/1/1/1 | 3/2/2/3/3/3 | passed |
| C06 Zero-waste box top | A + B | Linen plain weave · 4 | PE001 | 2/1/2/1/1/1 | 3/2/2/3/3/3 | passed |
| C07 Wrap robe | A + B | Cotton lawn · 7 | PE016 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C08 Deep-sleeve wrap robe | A + B | Linen blend · 10 | PE016 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C09 Longline T-shirt | A + B | Bamboo rayon jersey · 1 | PE002 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C10 Relaxed longline shirt | A + B | Chambray · 4 | PE025 | 2/1/2/1/1/1 | 3/2/2/3/3/3 | passed |
| C11 Gathered elastic-waist skirt | A + B · 465 × 560 | Cotton poplin · 7 | PE009 | 2/1/2/2/2/1 | 3/2/3/3/3/3 | passed |
| C12 Pocketed lined gathered skirt | A + B · 560 × 730 | Cotton voile · 10 | PE009 | 2/1/2/2/2/1 | 3/2/3/3/3/3 | passed |
| C13 Full circle skirt | A + B | Cotton sateen · 1 | PE010 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C14 Half-circle skirt | A + B | Linen · 4 | PE102 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C15 Quarter-circle skirt | A + B | Woven rayon · 7 | PE101 | 2/1/2/1/2/1 | 3/3/2/3/3/3 | passed |
| C16 Pocketed cuffed joggers | A + B | Cotton sweatshirt knit · 10 | PE006 | 2/1/2/1/1/1 | 3/2/2/3/2/3 | passed |
| C17 Uncuffed pull-on trousers | A + B | Cotton interlock · 1 | PE006 | 2/1/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C18 Gathered maxi skirt | A + B · 560 × 900 | Cotton lawn · 4 | PE009 | 2/1/2/2/2/1 | 3/2/3/3/3/3 | passed |
| C19 Flat book tote | 340 × 400 × 0 | Cotton canvas · 7 | PE028 | 2/2/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C20 Boxed grocery tote | 380 × 350 × 110 | Duck canvas · 10 | PE029 | 2/2/2/2/2/1 | 3/3/3/2/3/3 | passed |
| C21 Lined pocketed carryall | 410 × 340 × 120 | Cotton twill · 1 | PE028 | 2/2/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C22 Drawcord daypack | 300 × 400 × 90 | Cotton canvas · 4 | PE029 | 2/2/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C23 Zipper pencil case | 205 × 80 × 45 | Cotton drill · 7 | PE035 | 2/2/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C24 Lined cosmetics pouch | 230 × 150 × 70 | Waxed cotton · 10 | PE034 | 2/1/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C25 Fabric glasses case | 185 × 90 × 20 | Quilting cotton · 1 | PE031 | 2/1/2/2/2/1 | 3/2/2/3/3/3 | passed |
| C26 Jewelry organiser roll | 380 × 240 | Cotton sateen · 4 | PE032 | 2/2/2/2/2/1 | 3/2/2/2/3/3 | passed |
| C27 Fitted stretch glove | A | Four-way stretch jersey · 7 | PE041 | 2/2/2/1/2/1 | 2/2/2/3/3/3 | passed |
| C28 Bucket hat with faced brim | B · 290 × 95 | Cotton twill · 10 | PE038 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C29 Tie headband | 800 × 65 | Cotton lawn · 1 | PE040 | 0/0/0/0/0/0 | 3/2/2/2/3/3 | passed |
| C30 Wide wrap belt | 1750 × 95 | Cotton twill · 4 | PE046 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C31 Brush and tool roll | 475 × 305 | Cotton drill · 7 | PE033 | 2/2/2/2/2/1 | 3/2/2/3/3/3 | passed |
| C32 Flat beret | A · 275 × 28 | Wool flannel · 10 | PE036 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C33 Envelope cushion cover | 450 × 450 | Cotton twill · 1 | PE066 | 2/2/2/2/2/1 | 3/2/3/2/3/3 | passed |
| C34 Boxed seat cushion | 460 × 400 × 60 | Upholstery canvas · 4 | PE051 | 0/0/0/0/0/0 | 3/2/2/2/3/3 | passed |
| C35 Cylindrical bolster | 560 × 200 | Linen · 7 | PE052 | 0/0/0/0/0/0 | 3/2/2/2/3/3 | passed |
| C36 Small neck roll | 355 × 120 | Cotton sateen · 10 | PE053 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C37 Rectangular envelope pillow sham | 650 × 480 | Cotton percale · 1 | PE066 | 2/2/2/2/2/1 | 3/2/3/2/3/3 | passed |
| C38 Reversible placemat | 445 × 320 | Cotton canvas · 4 | PE056 | 0/0/0/0/0/0 | 3/3/2/2/3/3 | passed |
| C39 Reversible coaster | 110 × 110 | Quilting cotton · 7 | PE059 | 0/0/0/0/0/0 | 3/3/2/2/3/3 | passed |
| C40 Wrap French-press cozy | 355 × 145 | Quilted cotton · 10 | PE058 | 0/0/0/0/0/0 | 3/3/2/3/3/3 | passed |
| C41 Rod-pocket cafe curtain | 690 × 550 | Cotton voile · 1 | PE073 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C42 Zip-opening cushion cover | 530 × 380 | Linen blend · 4 | PE051 | 2/2/2/2/2/1 | 3/2/2/3/3/3 | passed |
| C43 Eight-arm gored octopus | 485 × 240 | Short-pile minky · 7 | PE085 | 2/2/2/2/2/1 | 3/2/2/3/3/3 | passed |
| C44 Tapered stuffed snake | 660 × 90 | Cotton velour · 10 | PE076 | 0/0/0/0/0/0 | 3/2/2/3/3/3 | passed |
| C45 Shark soft toy | 75% of catalog design | Cotton fleece · 1 | PE078 | 2/1/2/1/1/1 | 3/2/2/3/3/3 | passed |
| C46 Two-panel teddy bear | 185 × 260 | Cotton flannel · 4 | PE095 | 2/2/2/2/2/1 | 2/2/2/3/3/3 | passed |
| C47 Long-eared rabbit plush | 170 × 295 | Cotton velour · 7 | PE094 | 2/2/2/2/2/1 | 2/2/2/3/3/3 | passed |
| C48 Circular-panel Octoplushy | 70% of catalog design | Minky plush · 10 | PE085 | 2/2/2/1/2/1 | 3/2/2/3/3/3 | passed |
| C49 Four-panel triangle play ball | 170 × 138.8 | Quilting cotton · 1 | PE103 | 0/0/0/0/0/0 | 2/2/2/3/3/3 | passed |
| C50 Pointed-ear cat plush | 200 × 230 | Cotton fleece · 4 | PE094 | 2/1/2/2/2/1 | 2/2/2/3/3/3 | passed |

## Failures and root fixes

| Failure family | Correction and evidence |
| --- | --- |
| Missing seams and attachments | Each cut copy has named boundary treatments. Designs that turn or receive padding or filling also describe their assembly openings. Joins connect real surfaces in an explicit order. Internal placement lines must also lie on their host surface. A wrongly placed pocket can have the right seam length and still block export. |
| Incorrect cut contours and grading | Generators develop the cutting outline from the stitch geometry, with fold and hem treatment. The low-level geometry helper can no longer invent a graded nest by scaling a single shape. Each supported grade carries its own construction checks. |
| Seam fit and size | Mating lengths are measured to 1.5 mm. Any intentional ease has to be declared with an insertion instruction. Corrected examples include the shark lower-fin fit and the self-crossing upper-fin allowance at 113.8% scale, the shirt sleeve-cap residual, knit neck clearance, headband turn allowance and the octopus underside. |
| Missing layers and physical copies | Jacket shell, lining, undercollar and tailoring canvas are accounted for separately. The two welt strips make a single inside pocket. The jacket covers a single centre-back vent. Its double-vent and unvented variants stay gated pending their own seam and lining checks. The tracksuit is checked as two completed articles. Interfacing, ribbing and contrast stocks have their own purchase estimates where applicable. |
| Markings and sewing order | Transfer marks come from the checked graph, including paired notches, closures and distinct grain, stretch and nap directions. Guide steps refer to the same joins and material instances. Instruction level changes the wording while retaining the cutting geometry. |
| Layout and yardage | Purchase lengths use the actual grain-aligned placement and number of cut copies, including unfolded footprints. Cases that exceed the stated fabric width block print. |
| Actual print and navigation | The cover contains independent metric and imperial calibration marks. Tiled output includes registration, trim information and a map. The raster checks caught missing fold strokes that width and height alone could miss. The jogger welt now carries an explicit whole-face fusing instruction. The inspector distinguishes the ink used for cut lines from the nearby transfer labels. On the two corrected jogger welts, the reassembled ink differed from the intended size by 0.040 and 0.070 mm. Erased, recolored and oversized cutting lines still fail their regression tests. The 104-page jacket cutting sheet had 68 coincident label positions before the label-placement fix and zero afterward. The jacket guide now splits its cutting map into nine panels with numbered markers and 9-point names. A blocked legacy project remains recoverable through JSON. |

The baseline sweep included 1040 failed drafts, 880 unresolved inputs and 720 insufficiently verified drafts. The campaign sweep recorded 2640 passing, 0 failed, 0 unresolved and 0 unverified trials. The sweep uses bounded, generated input sets. It cannot establish that every imaginable measurement, fabric or combination works. [Before sweep](campaign-sweep-before.json) · [After sweep with tested ranges](campaign-sweep-after.json)

## Studio, files and deployment

The [screenshot gallery](screenshots/README.md) shows nine screens at 390 and 1440 px in light and dark, a blocked export and actual printed pages. The studio bundles the approved octopus artwork and its fonts. The 3D assembly view is labelled as an approximation. For plushes the checked quantities can be flat span (C43), muzzle depth and tail-root width (C45), or equatorial head circumference (C48). Stuffing changes the final shape. Digital checks establish printable geometry and declared mating lengths. Wear comfort, movement, stretch recovery, pressing, drape, load-bearing seams and stuffed shape still need real samples. [Offline preview test](campaign-preview-smoke.json) · [First five sew tests](SEW-TEST-SHORTLIST.md)

The campaign archive includes editable projects, SVG cutting sheets, tiled Letter PDFs, tech packs, the reference-verification record and screenshots. Its SHA-256 manifest covers every included file. Both the original outputs and improved outputs are identifiable by phase. The publisher PDFs stay in the private study set. [Owner’s campaign files](https://drive.google.com/drive/folders/1OwN5CAF7x4x5YKmr0kcKXh4xarCLU2xW)

Cloudflare Workers Builds watches this repository on the existing `pattern-engine` Worker. `main` deploys production and other branches upload previews. Both jobs build with Node 24.16.0 and `npm ci && npm run build`. The prior Worker version remains available for rollback. The owner chose to retain existing access settings. The pull request records the final preview, production deployment and offline smoke tests. [Hosting and rollback](https://github.com/FuzzyMediaco/Pattern-Engine-App#cloudflare-hosting)
