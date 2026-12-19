# ATELIER production rollout · 19 December 2026

The owner subsequently authorized platform-wide release of the existing work. This supersedes the deployment hold in the [original study](2026-12-19-atelier-construction-studio.md). The study's measurements stand. **The independent challenge originally produced zero complete three-turn sessions out of 60 in each mode.** Product availability and experimental success are separate claims.

## Rollout

| Change | GitHub | Public Worker | Private Worker |
| --- | --- | --- | --- |
| Studio, compiler, lessons, review, measured kits | [#18](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/18) · be297fc | bd0264d6-074b-4563-b20a-62b31722cf3a | 94448b48-14eb-4b62-b2a0-91a82bb8ff49 |
| Sizing, provider transactions, cloth, lining, fit evidence | [#19](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/19) · cf66598 | 9735be00-cd25-4419-8f01-e45690fcb0c5 | f436599d-d9ea-41db-9617-f1400265656f |
| Measured tape and collinear opening stops | [#20](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/20) · 7d27879 | 419e35e6-e38e-4587-beee-bddb36ffc0fb | 72bba548-65fb-4151-a5d2-d2035fb56ef2 |
| Joined dimensions from assembled panel measurements | [#21](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/21) · 2ee2032 | 35644f95-575d-4a0d-8584-f50334223751 | 06b3d4da-115c-4885-96a4-447d7b5d6890 |
| Reissue compatible saved guides | [#22](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/22) · 66781dd | 5b16c588-9a12-4836-9a38-4a341b389af3 | bb250343-60c8-4e89-9ab4-b78e6dd38de8 |
| Separate turned faces and material motion | [#23](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/23) · e3b31f0 | 50aadd2d-abc5-4e58-97ba-aa525d909652 | dcb8ca72-6440-4b01-884b-87b8cecdfa81 |

Public and private builds publish through the existing GitHub connections. Production uses main. The private branch is codex/provider-trial-deployment-manual-only. Match the deployed Worker version to the build receipt, compare the public response body with a clean main build, and verify GitHub and Relay refs. Different merge SHAs may share the very same Git tree. No account, grant, Stripe, AI key, budget, database, DNS or schema migrations were required. Membership remains required. Paid inference requires an eligible account.

## Engineering changes and evidence

- Cloud models can submit compact batches of edges or finishes. The adapter expands and validates them before compilation. All 229 retained valid encodings round-tripped unchanged. This does not establish how often unavailable invalid payloads would recover.
- A rectangular dimension set to `fit()` is evaluated from the matched finished seam. On an equal-copy chain it follows the shared rail divided by the physical copy count. Reopening and resizing re-evaluate the dependency. Explicit fit instructions can participate in programs and methods. Automatic literal sizing, depth adjustments, matched corner recovery and opening placement apply to eligible new AI proposals only. The original compiler rechecks all edits.
- Registered tapered walls, partial sweeps, layers and cloth with a bound exterior now have additional physical placement strategies. A continuous bound sheet is unfolded from the cut, hung on a shallow support and settled under gravity. Free edges on the registered mesh carry bias tape and stitching. A technical view remains a technical view when these conditions fail. The supported pose estimates gravity. It cannot establish wear, stiffness, sewing tolerances or fit.
- A measured angular or tapered shape still needs a producible cut. A straight in-seam opening can use a turned lip that meets the remaining seam on the same line. Its raw cut has the correct allowance step, paired stop marks and reinforcement directions. Reversals, missing reinforcement stock and intersecting cuts still fail.
- A full matching backing shares the bound raw edge even when the AI explicitly authored it. Comparison checks received cut and stitch bounds, the hem depth and treatment. Binding stock now follows connected runs across joined copies, with 80 mm per separate run for the two ends and a total rounded up to the next 50 mm. The reviewer gets the arithmetic so an end reserve is distinguishable from a missing notion.

Replaying the same 221 retained model proposals from earlier sessions against the first deployment and this revision gave the following stage counts. Each row is a terminal stage. These proposals include repeated attempts and failures. They are neither independent sessions nor new inference.

| Stage | First release | Updated |
| --- | ---: | ---: |
| Declined by compiler | 142 | 136 |
| Stopped by cut validation | 5 | 0 |
| Passed that validation but no solved pose | 42 | 44 |
| Solved pose | 32 | 41 |

Passing the local cut check does not unlock a working draft or demonstrate a complete design. Additional features and model review can still fail. In particular, neither a rod channel nor a reversible mechanism follows merely from valid hem stops. Retain unfinished projects for correction.

## How to verify

Use the signed-in studio at https://patternengine.app. For a portable example, open My projects, choose Import JSON, and select the project JSON from the exported kit. In Assembly, compare joined and exploded views. Play construction opens the generated actions. The Play, Pause and single-step controls change the timeline. Under Print choose SVG or the desired sheet format. Check the printed calibration marks at actual size before cutting.

Signed-in desktop and phone-sized Chromium verified project creation, dimension and component revisions, reopening, kit and SVG downloads on both releases above using on-device generation. A different signed-in session on the second release imported a locally created OpenAI project, exported a byte-identical SVG and advanced its 17-action lesson. An authenticated search reached the backend with HTTP 200 but returned no saved methods for the tested text. Real paid calls used synthetic briefs in a local browser with Worker bindings and a separately capped provider meter. These runs do not test a paying production account.

Local development tests covered a curved mat, two-panel hanging textile and open cylindrical container. The providers operated without catalog, retrieval or saved methods. Review caught a mismatched cut edge on the mat and later questioned a correct tape quantity on a flag. These are useful regression cases, not evidence of general success. No physical samples were sewn. Check a folded opening and lining on scrap, the bias wrap on tight curves, the wall and base under actual load and fitted garments on a toile.

## Joined measurements

The third release reproduced a stale height on the last turn of a new Claude run. The proposed rectangle changed from 80 to 115 mm. The lower piece remained 176 mm and the reviewer stopped the edit when the stored total stayed at 256 mm. A separate review request had already failed on the previous turn. OpenAI issued all three versions. A signed-in member imported the last OpenAI project in production, downloaded the identical SVG and played, paused, stepped and sought to the end of its 21-action lesson.

The next fix registers straight, full shared edges in a connected tree of nonoverlapping, bound panels with a common orientation. Only axes that matched the accepted parent's true outline are eligible. The compiler recalculates the joined stitch bounds and reruns the program. A locked mismatch or formula that would resize the cut a second time stops the transaction. This is deliberately inapplicable to pleats, rolled volumes, turning gaps and uncertain projections. On the recorded Claude edit, the recalculated height was 291 mm and the approximate sewn pose solved without cut blockers. This was a deterministic replay, not a fresh Claude review.

The local pilot ledger now shows $14.315993 settled and $0.086248 reserved against $20, including the prior challenge. Do not count interrupted or replayed turns as newly completed sessions.

## Reopening older projects

On release 118, the signed-in browser loaded all 13 protected JavaScript files byte-for-byte against the main build and played an older maxi skirt through action 84. Its SVG layout changed, while all 145 paths stayed identical. An older lined case failed to import. The saved join directions said “match all edges” instead of specifying stitch lines and the compiler tracked a different byte count. The old proof correctly prevented a silent reprint.

For an issued, reviewed program with an intact record, the studio can now compile its source into a separate guide. It compares physical pieces, material, join coordinates, finished edges, operations and item relationships, then repeats the assembly check and runs the new export checks. A revised guide gets its own issue and leaves the original alone. Working or modified drafts do not qualify. In local Chromium the recovered zip case kept all eight path and stitch pairs. Independent tests covered two older lined cases and the repeated-wall container. Recheck any already cut work against its original guide before mixing revisions.

## Sewn pairs

Release 121 reopened both zip cases, an older bin, a maxi and a flag with the same cut and seam paths. A new signed-in on-device session started with “maxi skirt”. Its first, second and third SVG files contained distinct hem arcs. The final four arcs each measured 800 mm and the 35 mm folded band plus 955 mm center drop remained 990 mm. Reopening reproduced the final SVG exactly.

The next solver handles a shaped front and lining sewn together and turned through a checked gap. Both faces need congruent, registered seams and corresponding meshes. It preserves free edges on matching hemmed ends and fits the lining independently against the front. This is a gravity and cloth contact estimate at a supported top edge. It does not establish the existence of a rod casing, a clasp or any other mechanism. On the same retained proposals as above, two more arrangements from one request reached the sewn preview, giving 43/221. Their appearance does not establish that every requested feature was engineered.

## Linked layers and constraint precision

The signed-in release 124 run reproduced the same three hem sweeps. All six imports preserved their cutting contours and stitching paths. The separate real Claude flag trial reached 235, 256 and 291 mm. The bottom cutting contour stayed unchanged on the third turn.

A new OpenAI trial failed on a feature field and then the minimum constraint tolerance. A turned lining had also been described to both providers as a flat backing. A zero equation tolerance now means an actual zero residual. The search rescales its steps separately. A panel with form `path` and a `profile` ID follows the referenced flat boundary, including named subedges. It keeps an independent material and still needs its own registered seam partners. The evidence check distinguishes permanent backing from a sewn, turned pair. Excluding several materials and finishes together must preserve positive requests elsewhere in the brief.

The first eight saved follow-up proposals included six previously blocked by a false demand for padding and a failure to count sewn lining. They compiled and reached a sewn view in replay. One reversed contour and one insufficiently anchored gap still failed. These are retries on one design. The independent challenge score is unchanged.

## Recovery

Keep both service bindings and account data. If this revision causes regression, restore the previous public and private Worker versions from the preceding verified row, verify the login boundary and reopen a saved project. To roll back all ATELIER releases restore the pre-ATELIER public 98ddd20d-f29a-4119-bcdb-797fa66715ca and private b5cc6a58-4584-4c98-8b38-ce2781f25e54 after saving recent project JSON. Older compilers may not understand new instructions. Keep those files intact for forward recovery. Reconcile source with a reviewed revert on GitHub and mirror the same refs to Relay. Do not reset account or billing data.
