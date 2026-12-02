# Generative design evaluation

## Integrated application and print evidence

The browser harness supplied fixed responses to the cloud endpoint. The browser ran the real workspace, saved project contents, assembled meshes, and exported PDF and SVG. These examples exercise the product from proposal to print and measure the effect of a bounded, explicitly targeted correction. They do not measure model quality.

| Design turn | Crown height | First arm centerline | Cut pieces | Measured arm attachment banks | Turning opening |
| --- | ---: | ---: | ---: | ---: | ---: |
| Design a stuffed octopus 12 inches tall | 304.8 mm | 202 mm | 26 | 16 | 90 mm |
| Give it longer, curled arms and a less round head, with one targeted correction | 304.8 mm | 266 mm | 26 | 16 | 90 mm |
| Make it like this, with consent for the attached synthetic illustration | 304.8 mm | 234 mm | 26 | 16 | 90 mm |

Each arm has two attachment banks. The desktop and mobile paths verified that attempting photo intake without consent made zero design requests. The revised draft kept the entered height and changed both cutting outlines and measured seam lengths. The same harness checked a scoped unsupported response and a single corrective review followed by a second review. The geometry unit tests also cover an irregular enclosure with a reflected base and a top reinforcement, and reject overlapping limbs.

[Starting assembly](initial-assembly.png) · [Revised assembly](revised-assembly.png) · [Reference assembly](reference-assembly.png) · [Synthetic image](synthetic-reference.jpg)

[Mobile intake](mobile-intake.png) · [Mobile photo intake](mobile-photo-intake.png) · [Mobile revised assembly](mobile-revised-assembly.png)

[Revised A0 PDF](revised.pdf) · [Revised SVG](revised.svg) · [Independent PDF measurements](fixture-measurements.json)

The physical-looking contours remain approximate. The mantle has visible facets and the arm pose lacks cloth contact and drape. These views are evidence for geometry and workflow. They do not establish close resemblance to the user's product photo or imply anything was sewn.

## Existing offline regression

- All 50 offline briefs passed, covering 68 independent size runs. All 2,640 parameter trials and 66 deterministic repeat comparisons passed.
- The standalone HTML completed the offline Firefox mobile flow, including a blocked local Worker, the original octopus revisions, saving projects, and printable files with zero HTTP requests.
- 103 JavaScript and TypeScript tests, seven independent Python tests, strict TypeScript and the production build passed. The local Workers runtime verified fail-closed access, consent, JPEG bounds, concurrent quota and single-use review tickets.

## Live Cloudflare inference benchmark

On December 2, 2026, the owner approved a one-day benchmark up to $0.11 on the existing Workers Paid account. Twenty responses reported 1,470.831 neurons in total. That is **$0.0162 at the published overage rate before the shared free grant**. The connector could not inspect billing. The benchmark used an original synthetic reference and generated previews. The user's reference photo stayed local. Public inference remained disabled.

| Trial | Draft outcome and visual finding |
| --- | --- |
| Realistic octopus | 26 valid cut pieces, eight attached limbs and a 304.8 mm body. The faceted tapered body and simplified limb pose still miss natural proportions. |
| Round cartoon octopus | 28 valid cut pieces. The model gave it eight 500 mm arms despite the short/plump brief. Scout returned a false visual pass. A separately prompted correction with a numeric maximum reduced all eight centerlines to 120 mm and widened the body to 275 mm. |
| Long-armed octopus | 26 valid cut pieces with eight 250 mm arms. The body repeated the first designs' basic taper. The set needs better differentiation and pose. |
| Synthetic-reference octopus | Scout identified the subject, but its first plan was too narrow at the attachment ring. A separate geometry correction with explicit feedback produced 26 valid pieces and 16 matched attachment banks. Real reference resemblance remains unverified. |
| Five-sided protective cover | The model initially enclosed the opening and used ten points. A feedback-guided correction produced the requested open bottom and reinforcement at the locked dimensions, but still used ten corners. |
| Four-limbed fantasy seed | Both proposals were rejected for insufficient attachment space. No cut pattern was produced. |

Llama 3.1 8B Fast recognized the construction family at roughly 4–7 neurons in the measured intake runs. A trial with numeric intent checks returned enclosure fields for a plush brief. The Worker now rejects incompatible fields and makes one stronger text retry. Llama 3.3 70B used roughly 61–149 neurons for the measured normalized plans and repairs. It generated distinct seam maps but routinely misinterpreted proportions, counts or style. Scout could read the image and review a generated preview. Its false pass shows why visual review needs measurable quality criteria. GPT-OSS 20B used 43 neurons and produced an implausible single-arm outlier in the initial architecture. The 11B vision endpoint required a separate license acceptance, which was declined for this trial.

The hosted end-to-end path, cost distribution under realistic repeated use, fully autonomous correction, the actual reference-photo workflow and the mandatory visual/generalization gates remain open. This benchmark directly exercised the Cloudflare model API and then ran the real drafting engine locally on the returned design plans. The browser workflow above substitutes fixed endpoint responses to test application behavior. The recorded probes and scripted review do not constitute a hosted production test.

Seven returned plans passed SVG and A0 print checks. The largest measured vector outline deviation was 0.125 mm. The largest vector and raster bounds deviations were 0.002 mm and 0.153 mm. [Independent print measurements](model-pdf-measurements.json)

[Raw model receipts](model-receipts.json) · [Local drafting results](model-drafting-results.txt) · [Price schedule](https://developers.cloudflare.com/workers-ai/platform/pricing/)

[Realistic model draft](realistic-model-preview.jpg) · [Initial cartoon model draft](cartoon-model-preview.jpg) · [Corrected cartoon draft](cartoon-repair-model-preview.jpg) · [Long-armed model draft](long-model-preview.jpg) · [Corrected synthetic-reference draft](photo-repair-model-preview.jpg) · [Corrected protective cover](cover-repair-model-preview.jpg)

Physically sew the baseline and corrected octopus and one irregular cover to compare arm fullness, stuffing access, opening behavior, seam orientation and final dimensions. This work made no physical sewing claims.
