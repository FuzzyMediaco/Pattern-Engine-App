# Pattern Engine production release and plush drafting follow-through

December 3, 2026. Canonical repository `FuzzyMediaco/Pattern-Engine-App`. [Live studio](https://patternengine.app/) · [Reconstruction PR #10](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/10) · [Architecture review](https://github.com/FuzzyMediaco/Pattern-Engine-App/tree/docs/architecture-review-2026-12-01)

## Owner direction

Fix recurring designs and weak resemblance with a model-led construction plan and deterministic measured pieces. A conventional bomber needs recognizable fronts, back, sleeves, lining, rib trim, pocket pieces and working zipper marks. The actual fabric pieces, seam graph, preview and print must agree. Replies should apply real revisions, protect confirmed measurements and explain unsupported constructions without internal debug messages. Keep the mauve and white identity, the octopus mark, existing account controls, saved projects and provider budgets. The owner retired the standalone offline download and requested publication of the verified reconstruction while improvements continued.

## Published reconstruction

PR #10 merged as `ed2e4d20144e18b3ec97f72eba4a1a6d84455a35`. The public build `8736f502-1587-4c72-a6b5-7f1c71d63074` published `pattern-engine` version `353ac21a-9d5c-43c6-9371-794ab85f1981` at 100%. The private build `879180b4-17e1-4aad-a83e-86a88e590cc5` published `pattern-engine-provider-trial` version `68826c74-5ba8-4dcd-8758-1c3868bc4d25` at 100% from `9dc09725de6d863ae7cbc6aa4824aaf6422c2d9b`. The two commits have the same tree. Main continues to trigger the public build. Private builds use the existing manual trigger `235f5331-1f60-4f15-8086-cbe2fba373f3` and `wrangler deploy --env provider-trial --keep-vars`.

The production browser passed account creation and sign-in, phone drafting and assembly, a true-size A0 PDF and SVG download, local project save and reopening, sign-out and desktop sign-in. One QA member was created using a reserved testing address and its test sessions were signed out. The retired `/pattern-engine.html` endpoint returned HTTP 410. The production account endpoint reports `checkoutAvailable: false`. No payment was attempted. [GitHub quality run](https://github.com/FuzzyMediaco/Pattern-Engine-App/actions/runs/47030392411) · [Production phone](../docs/qa/reconstruction/followthrough/production-phone-assembly.webp) · [Production desktop](../docs/qa/reconstruction/followthrough/production-desktop-workspace.webp)

The archived lined bomber fitting sample went from 29 cutting templates and 101 Letter pages to 11 and 47. Its cut geometry matched the SVG within 0.125 mm in Letter, A4 and A0. The live OpenAI brown bomber printed on four A0 sheets. The 3D garment remains an approximate pose driven by its authored pieces. The outer and private Workers before PR #10 were `e7d674d2-5164-450b-8b64-0d2897d74bad` and `4419d61f-7a73-4996-b491-dab298154a6d`. [Bomber comparison and exports](../docs/qa/reconstruction/README.md)

## Follow-through implementation

- `src/local/developable/appendage.ts` drafts a measured straight section followed by a tangent circular bend. An independent centerline test checks the specified length and projection. Inside-rail clearance, quarter skins and the canonical attachment boundaries use the same form. The optional `straightLeadFraction` setting works in planning, conversation edits, saved specs and assembly. Old designs retain their earlier curves.
- `worker/planDraft.ts` generates the same cut allowances and marks as the studio during plan validation. A small lifted tail can have matching stitch rails and still have a collapsed cutting line. For a new design without an explicit bend angle, the solver can ease a single affected component’s bend and disclose the change. It retains the part, material, dimensions, attachment and stitch registrations. An explicit 38° in the regression fixture keeps that angle and surfaces the conflict to the planning loop.
- `worker/reviewCorrection.ts` tries up to three individual findings when the combined correction is unsewable. The replacement must satisfy the brief, preserve confirmed values and pass print preflight. An edited open curl can be reconciled with the original requirement that the tip return inward. Unchanged cuts cannot be reported as geometric repairs.
- `src/ai/sewingEvidence.ts`, `worker/models.ts` and `src/App.tsx` pass measured projection, inward return and attachment sector into review. A second review can compare the corrected assembly with the original from the same angle. A better draft can remain visible with its unresolved findings and an undo step. A partial improvement retains the `needs-work` assessment and test-draft export label.

## Measured results

| Controlled replay | Original | Revised |
| --- | --- | --- |
| Turtle head centerline | 38 mm | 29 mm |
| Turtle head nominal stuffed shoulder diameter | 15.92 mm | 27.37 mm |
| Turtle crown width | 36.80 mm | 24.73 mm |
| Octopus arms’ outward centerline travel | 61.51–65.54 mm | 109.57–125.78 mm |
| Octopus nominal stuffed shoulder diameter | 35.01–38.20 mm | 52.20 mm |
| Octopus body height | 304.80 mm | 304.80 mm |

The turtle retained six attachments, its 55 mm turning opening and 22 templates. The octopus retained eight upright arm attachments, 116 seam connections, the contrasting underside and an 85 mm turning opening. The controlled replay changed 11 turtle cut outlines and 32 octopus cut outlines. Every measured A0 vector outline matched its SVG within 0.125 mm. The turtle uses one A0 sheet both ways. The more extended octopus uses three A0 sheets, up from two. [Turtle assembly](../docs/qa/reconstruction/followthrough/turtle-assembly.webp) · [Turtle cutting pieces](../docs/qa/reconstruction/followthrough/turtle-pattern.webp) · [Octopus assembly](../docs/qa/reconstruction/followthrough/octopus-reference-assembly.webp) · [Octopus cutting pieces](../docs/qa/reconstruction/followthrough/octopus-reference-pattern.webp)

Download the revised true-scale drafts and their measurements for comparison. [Turtle A0](../docs/qa/reconstruction/followthrough/turtle-revised-a0.pdf) · [Octopus A0](../docs/qa/reconstruction/followthrough/octopus-reference-revised-a0.pdf) · [Before-and-after measurements](../docs/qa/reconstruction/followthrough/before-after-measurements.json)

Real OpenAI sessions in the signed-in test studio produced a printable 22-template turtle and a corrected 42-template reference octopus. The second octopus review judged the revised version closer to the synthetic reference and still flagged the front arm spread. The turtle review incorrectly described a requested opening relocation. Review context now explicitly distinguishes the maker’s request from seam evidence. The two initial follow-through benchmarks with real model responses used about $0.23 in estimated OpenAI token charges. They used test data and a separate bounded ledger. [OpenAI turtle](../docs/qa/reconstruction/followthrough/live-inference-turtle.webp) · [OpenAI octopus](../docs/qa/reconstruction/followthrough/live-inference-octopus-reference.webp)

## Regression and follow-up release

The follow-through branch is `codex/plush-visual-followthrough`. Four focused regressions replay the model’s estimates and verify measured geometry, compatibility with saved designs, clearance, and scope of revision. Run `npm test`, `npm run lint`, `npm run build`, `npm run campaign -- --strict`, and the workerd checks in `.github/workflows/quality.yml`. The 218-test suite, strict type checks, production build and workerd regression checks passed in the workspace. Run the signed-in studio on the published revision after both Workers finish deployment. The follow-through PR carries its final deployment receipt and check links.

## Prioritized remaining work

1. Sew a lined bomber toile, a turtle and an octopus in the specified fabrics. Check bomber arm mobility, lining turn, zipper tape path and rib recovery. Check turtle stuffing access and head pose. Compare the octopus’s front arm spread after real stuffing. Capture photos and deviations at named seam landmarks. [Physical sewing protocol](../docs/qa/reconstruction/README.md#physical-sewing-protocol)
2. Broaden the validated shell and fitted-block library with attached facial marks, material-aware cloth constraints, regular grading and complex garment fit. The round projections are computed approximations. The known set of validated constructions and test samples does not cover every design a maker can describe.
3. Compare locked body width and depth with the actual registered polygon ring spans, especially on six- and ten-sector shells. Introduce a versioned correction for new drafts and keep saved curves stable. Height locking is covered by the existing regressions.
4. Test a paid AI generation through an entitled production account. The signed-in production smoke exercised native drafting because an ordinary member has no paid AI entitlement. Checkout still needs the restricted live Stripe API credential, the signing secret for the production webhook and the applicable mapped prices before it can be activated. Keep the existing tax choice and on-platform provider ledgers. [Cutover runbook](../docs/ops/provider-trial-cutover.md)
5. Resolve the inherited FreeSewing dependency advisories with a compatible upgrade and measured CAD replay. No package manifest changed in either release.
