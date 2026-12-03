# Pattern Engine sewing engine reconstruction

December 3, 2026. Repository `FuzzyMediaco/Pattern-Engine-App`, base `7d87bed0e5a30fc9da2ad16bc00c7dfb088bf366`, candidate branch `codex/sewing-engine-reconstruction`. The implementation is `6efebb9f724ef4067b93b184b3f006ddd4111ebd`. This handoff and its evidence are tracked on the candidate branch. The previous full deployment is preserved while the candidate is reviewed.

[Draft PR #10](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/10) · [GitHub quality run for the implementation](https://github.com/FuzzyMediaco/Pattern-Engine-App/actions/runs/47029887503)

## Owner direction

Replace the construction that produced a strip-based brown bomber and over a hundred printed sheets. Prioritize conventional sewable parts, exact shared geometry, useful instructions, compact prints and a recognizable assembly. Trace and improve actual AI intake, revision and repair. Keep the mauve Pattern Engine studio welcoming on mobile. Preserve existing account and saved-project behavior and apply the previously chosen spending and photo-consent boundaries. Publish to the existing Cloudflare domain only after the quality gates pass.

The canonical repository is Pattern Engine App. The older standalone offline HTML download was retired by the owner after the account-gated site launched. Retain local drafting and export inside the studio. Treat the retired download decision as operative when interpreting generic references to an offline edition. [Prior studio handoff](2026-12-03-pattern-engine-studio-redesign.md) · [Architecture review branch](https://github.com/FuzzyMediaco/Pattern-Engine-App/tree/docs/architecture-review-2026-12-01)

## Implemented

- `src/local/developable/setInBlock.ts` solves front and back armholes, shaped neckline, shoulders, facing split and curved cap lengths. `bomber.ts` builds one back, paired fronts and sleeves, shell facings, lining, patch pockets and stretch rib trim. `bomberDetails.ts` registers turning, pocket access, usable separating zipper length, stop marks and measured sleeve clearance. Existing saved strips retain their geometry on import.
- `src/utils/bomberAssembly.ts` consumes the authored stitch outlines and cap registration. It provides a coherent approximate garment and optional front and back projections of the same assembled pieces. Exact endpoint pairs and physical cut quantities are regression-tested. The approximate pose has no physically verified fit or collision claim.
- `src/utils/patternExporter.ts` compares compact print placements against the prior shelf layout before adopting them. Grain direction and actual cut geometry use the same piece data throughout. Material names print consistently. Digital preview discrepancies appear in the workspace and print package separately from construction checks.
- `worker/models.ts`, `worker/planDraft.ts`, `worker/revision.ts` and `worker/index.ts` route into construction-specific planning, declare real stitch and cut interfaces before returning a component plan, and feed local failures back into bounded plan repair. They separate maker-facing messages from diagnostics. `worker/providerSchema.ts` resolves enum-tagged strict output branches before removing optional nulls. This fixed real valid model replies previously rejected for named shirt, hoodie, sweatshirt, tee and skirt blocks.
- `src/ai/compile.ts` adjusts estimated root capacity within the stated envelope and can modestly enlarge unconfirmed dimensions when necessary. It redistributes tightly packed cross-sections and picks a sewn edge with enough room for a turning opening. Brief checks separate an articulated head from its host shell. The kernel can develop short surface attachments with the same seam and offset checks.
- `src/ai/catalogPlan.ts` uses the repository’s pinned measured CAD foundations for ordinary shirts, sweatshirts, hoodies, tees, joggers and circle skirts. `src/ai/bagPlan.ts` uses measured boxed construction for lined or unlined totes, pouches and soft daypacks with supported pocket, strap and closure options. Keep advanced garment and bag feature limits explicit.
- `src/App.tsx` and the intake components isolate a clearly new project from previous dimensions, retain detailed change evidence, and keep provider controls inside Project tools. The mobile workspace has dedicated access to the conversation, assembly, pattern, sewing steps and export. The studio mark animates during planning and respects reduced motion.

## Verification and evidence

The earlier 207-test suite was the baseline. The candidate passed 214 tests and the strict application and Worker type checks. The build succeeded with the existing oversized-chunk warning. Real workerd checks passed for account and provider access, consent, quota, Worker origin guards and replay. The deterministic campaign passed 50 briefs with 68 export runs and 2,640 parameter trials. A separate 15-case browser lab completed measured exports from actual AI plans.

Live OpenAI sessions exercised 54 distinct synthetic briefs with a separately recorded QA budget. Thirty-seven produced direct SVGs. Seven additional CAD plans passed the browser print lab. The brown bomber, turtle and reference octopus were also exercised through the signed-in browser path with real OpenAI visual review and a local account fixture. Workers AI ran small real 8B and 70B intake probes. Both missed expected turtle appendages in these probes. The 70B model also returned a conventional bomber that passed the deterministic checks. With its intended workspace supplied, Anthropic produced an octopus with a measured revision, a photo-driven octopus and a baby turtle. Its first attempt failed to carry the offered fitting sample into the next turn. The context repair attached the choice to the original brief and a real Anthropic retest then produced the 11-template lined bomber. External provider receipts total approximately $2.83 for the OpenAI and Anthropic QA work, using the application’s token price estimates. The fee ledger for production was untouched.

See the evidence directory for confidence limits, failed cases, PDFs, screenshots, exact outline measurements and model receipts. [Evidence and controls](../docs/qa/reconstruction/) · [Physical sewing protocol](../docs/qa/reconstruction/README.md#physical-sewing-protocol)

The production dependency audit reported 29 high-severity package entries and one moderate entry. Those entries trace to inherited `lodash.set` and `lodash.unset` advisories in the pinned FreeSewing graph. Both package manifests match main. Review reachable inputs and choose a compatible patched dependency path before broadening release. The audit's suggested older FreeSewing major requires a CAD compatibility review.

## Release status

Candidate inspection and testing were local. Public production still serves the prior application. The public account session returned `required: true` with a signed-out account. No production account or payment transaction was used for QA.

| Worker | Pre-release version at 100% |
| --- | --- |
| `pattern-engine` | `e7d674d2-5164-450b-8b64-0d2897d74bad` |
| `pattern-engine-provider-trial` | `4419d61f-7a73-4996-b491-dab298154a6d` |

The public app and private provider executor publish separately. Coordinated release requires verification of both builds and current production bindings, including the existing provider ledgers. Deployment and merge are held because the visual and construction acceptance work still has genuine gaps. Roll back by promoting the matching previous versions if a later release fails smoke tests. Preserve the existing account and billing data throughout.

## Resume in this order

1. Run the browser workflow against the final candidate and verify the short-tail turtle and contrasting underside octopus against photographs and an independent visual reviewer. Preserve all requested components and locked dimensions while repairing the shapes. Add independent measurements of limb projection and head width. A meaningful reference revision must change the actual cut.
2. Close the sewing quality gaps on the conventional bomber. Complete a lined toile, resolve the small visual underarm sliver against the registered mesh and compare fit and rib recovery on a wearer. Verify the zipper tape path through its two segments. Use the 11-template regression as the baseline. Improve A0 placement if the narrow remaining tile is still needed.
3. Run the complete visual acceptance flow through Anthropic on the existing private executor with an approved test account. The isolated Anthropic bench established that drafting works after resolving workspace and fit-choice context. Confirm the deployed workspace and controlled budget under the actual account path.
4. Expand practical blocks for tailored trousers, corsetry, complex bags and articulated plush with true head shaping and markings. Current special cases need visible guided limits. The assembly poses still need real cloth constraints and fit validation. Re-run the user’s failures and the original corpus after adding each capability.
5. Before release, run `npm test`, `npm run lint`, `npm run build`, the workflow in `.github/workflows/quality.yml`, actual project save and PDF export, and account and inference smoke checks with authorized test data. Merge only with the applicable visual and construction gates satisfied. Verify both Worker versions and use [patternengine.app](https://patternengine.app) for the final production smoke.

The safe next work stays on the candidate branch. Use the project files in the evidence and prior gallery to reproduce the checks. Keep credentials and account records in their configured stores.
