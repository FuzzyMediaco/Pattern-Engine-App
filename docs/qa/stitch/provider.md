# Comparative text planning with paid APIs · 18 December 2026

A local workerd pair exercised the studio-to-private-Worker service binding, two synthetic accounts, browser-origin checks, a photo-consent rejection, and SQLite budget reservations. The four synthetic text prompts in [the harness](../../../scripts/stitch-provider.mjs) and their edits were run on both providers. A separate diagnostic sampled the held-out briefs. The harness passed accepted provider turns to the real `construct`, `draftLocalPattern`, intake checks and export checks. It serialized, reopened and rechecked each clear project. No production account, live site, payment or real user file was used. This tests text planning and digital drafts. It does not measure appearance, physical construction or successful use on a phone.

## First pass

| Brief and edit | OpenAI · gpt-6.2-sol | Anthropic · claude-sonnet-5-5 |
| --- | --- | --- |
| Flowing beginner maternity trousers. Switch from adjustable back elastic to nonelastic tabs. | Initial 10 cuts and 20 joins. Edit failed. The returned 12.7 mm pitch was below the 20 mm minimum for fabric tabs. | Numeric ease arrived as null. Construction rejected the action, so there was no saved project to revise. |
| Canvas bomber, corduroy collar, silk lining, two patch pockets, an inside pocket. Shorten only the aperture ½ inch. | Both turns cleared. 22 cuts, 75 joins. 146.05 → 133.35 mm aperture. Retained the 165.1 mm zipper. One outline and three marked panels changed. | Both turns cleared. Same inventory and aperture change. Also changed stock zipper from 170 to 157.3 mm, an unrequested second outline change. |
| Lined backpack with a protected removable USB-C route and battery holder. Move the exit from right to left. | 19 cuts, 46 joins. Sample plug 12 × 7 mm. The edit changed two sets of placement marks and no outlines. | 21 cuts, 53 joins. Sample plug 14 × 8 mm. Same mark-only move. |
| Diaper tote with removable bottle sleeve, wipes and divider. Increase insulation to 7 mm. | 25 cuts, 59 joins. 70 mm sample bottle. Increasing insulation from 5 to 7 mm changed six outlines and eight sets of marks. | 25 cuts, 59 joins. 76 mm sample bottle. Same count of changes. The first model response omitted explicit insert operations. The local text resolver supplied them. |

| Provider | Calls | Checked and reopened | Input tokens | Output tokens | Median elapsed | Token estimate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| OpenAI | 8 | 7 | 31,925 | 2,491 | 5.02 s | $0.088760 |
| Anthropic | 7 | 6 | 37,782 | 2,890 | 4.47 s | $0.104464 |

All 15 attempts had usage receipts, including the two failures. The first pass used **$0.193224** at standard uncached rates. Both models received the same briefs. Neither had an extra model repair round. The observed mechanical changes include the deterministic resolver, which can supplement or override model choices. The harness reports model actions separately. A clear downstream check cannot establish that a requested edit was fully respected.

## Recheck after corrections

The same failing action sequences were first replayed locally. An omitted numeric value now keeps the sample. An unconfirmed 12.7 mm pitch no longer overrides the minimum 20 mm tab spacing. An aperture-only edit preserves a compatible saved zipper even if the model proposes another length.

Next, both providers received all four briefs again, followed by all four edits. The second request included the current concept, active construction program, initial prompt and designer response. All **16 new paid turns** produced a structured concept, cleared the software checks and reopened from portable JSON. Each of the eight follow-ups retained its parent’s overall scale fields.

| Revision | Measured changes on fresh calls |
| --- | --- |
| Adjustable waist | Both changed 10 cuts to 12. Hem and inseam remained 640 and 790 mm. OpenAI’s sample travel changed from 76.2 to 80 mm to fit 20 mm tab spacing. Anthropic’s remained 150 mm. Anthropic omitted the edit operations and the local resolver interpreted the requested tabs. |
| Inner pocket | Both changed 146.05 to 133.35 mm. One support outline and three panels’ marks changed. OpenAI retained 177.8 mm stock. Anthropic proposed 157 mm and the resolver retained 170 mm. |
| Cable route | Both moved right to left with two sets of marks changed and no outline changes. The sampled plug sizes stayed 12 × 7 mm and 14 × 8 mm respectively. |
| Bottle sleeve | Both changed insulation from 5 to 7 mm, resizing six outlines and eight mark sets. Bottle diameters stayed at 76.2 and 76 mm respectively. |

| Provider | Calls | Input tokens | Output tokens | Median elapsed | Token estimate |
| --- | ---: | ---: | ---: | ---: | ---: |
| OpenAI | 8 | 32,369 | 2,275 | 4.83 s | $0.087488 |
| Anthropic | 8 | 44,268 | 3,300 | 4.00 s | $0.121536 |

The recheck used **$0.209024**. Total for both four-brief runs was **$0.402248** across 31 receipted API calls. All 16 saved concepts also cleared a subsequent local replay. This limited sample does not demonstrate open-ended generation.

Run `node --import tsx scripts/stitch-provider.mjs --replay` with no credentials to reproduce all 16 recheck drafts from [sanitized model plans](./provider-fixtures.json). It exercises the construction, export checks and JSON round trip at zero API cost. The fixtures omit model prose, replace titles and do not test provider availability. No live request is made by replay mode.

## Broader diagnostic on 60 held-out briefs

Every [held-out prompt](./heldout.json) was sent once. Odd numbers went to OpenAI and even numbers to Anthropic. That gives three assignments per provider in every category. Only the brief was supplied, with no title or proof annotations. The 17 drafts that passed the initial software check and reopened each received their assigned revision. The other 43 lacked a checked project to revise. [Per-turn outcomes](./provider-heldout.json) include unsuccessful attempts and token receipts. The providers received different requests in this set, so their counts cannot establish a head-to-head winner.

| Phase | Provider | Checked draft | Limit | Question | Construction error | Intake warning |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| First | OpenAI | 5 | 18 | 7 | 0 | 0 |
| First | Anthropic | 12 | 12 | 2 | 2 | 2 |
| Edit | OpenAI | 3 | 1 | 1 | 0 | 0 |
| Edit | Anthropic | 7 | 2 | 2 | 1 | 0 |

Of 60 first attempts, **17 cleared draft checks**. That is not a measure of functional success. For example, the H004 glasses-slot wrap had a single face with no separate registered slot construction. H010 requested folding fan shoulders and received a bridal-slip panel set and overskirt. H020 and H034 produced physically plausible bag drafts but the intake check caught missing components or the wrong construction. Questions and honest limits can be useful, though they do not deliver finished projects.

Only ten follow-up drafts cleared the same checks. Six changed sampled outlines. H004, H014 and H048 changed marks only. H054 had no measured outline or mark change. This harness compares the constructed artifacts before the interactive session's unchanged-revision safeguard. It does not claim the UI would accept an unchanged revision, or that changed geometry satisfied the edit. H036 requested an 85 mm grip, exceeding the supported range. That revision failed.

The 77 user turns used 78 API calls, including a Worker schema retry on H014. OpenAI reported 138,430 input and 5,825 output tokens over 35 calls, estimated **$0.335110**. Anthropic reported 233,736 input and 17,128 output tokens over 43 calls, estimated **$0.638752**. Median elapsed time across all attempted turns was 2.52 s and 3.68 s respectively. These medians include brief declines and questions. The broader run cost **$0.973862** of a separate $2 ceiling, with zero outstanding receipts. The combined measurement for the anchors and broader run was **$1.376110** across 109 calls.

## Reproduction and limits

The default run sends no requests. For an explicitly authorized live run, provide both server-side API keys through the environment and, if required, the Anthropic workspace ID. Use `NODE_USE_ENV_PROXY=1 NODE_USE_SYSTEM_CA=1 node --import tsx scripts/stitch-provider.mjs --live-providers`. The optional argument `--cases=waist,jacket` limits cases. Set `STITCH_TEST_MICRO_USD` to the remaining authorized amount in millionths of a dollar before each run, at most one dollar for anchors. The separate `--holdout` mode permits at most two dollars and 89 upstream calls. It runs at most three concurrent requests and checkpoints each result. The 89-call ceiling leaves room for the 31 earlier anchor calls under the Worker’s 120-per-hour policy. Always account for any other calls in the same budget window. This isolated harness does not mutate the hosted trial ledger.

The guard permits only the fixed endpoints, selected models and one text block, with at most 3,000 output tokens. It reserves each request conservatively using its serialized byte count plus 8,192 tokens for framing and schema overhead, and the higher applicable rates. A missing receipt retains the reservation and stops that provider. Accounting uses [OpenAI pricing](https://developers.openai.com/api/docs/pricing.md), [Claude pricing](https://claude.com/pricing) and [the project tariff](../../../worker/externalTrial.ts). Both models here were $2 per million input and $10 per million output tokens. The harness reserves OpenAI at $4/$15 until the receipt confirms short context. Rates are estimates before taxes, credits or rebates. Review current rates before future runs.
