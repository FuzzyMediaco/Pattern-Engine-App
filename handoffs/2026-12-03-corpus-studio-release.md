# Pattern Engine corpus studio

December 3, 2026. The release integrates the existing 1,000-record corpus, scoring prototype and Claude/ChatGPT evidence bridge with the signed-in application. The owner authorized deployment to the existing custom domain and requested a working description-to-pattern flow, minimal UI changes and recent activity for debugging. [Live studio](https://patternengine.app/)

## Application path

- Pattern search is the signed-in home. Enter a description, optionally add body measurements such as chest=42 in, and open the ranked results. The Drafting Studio, project library, tech packs and account menu are accessible from the same workspace. [Direct drafting studio](https://patternengine.app/?workspace=draft)
- Search compares the request with publisher titles, named construction evidence and available body profiles. One result per source design keeps repeated sizes from dominating. Text match reflects relevance to the description. Separate draft similarity compares matching piece names, counts, construction, extents and printed contour lengths. Evidence coverage excludes metrics with insufficient comparable evidence.
- Open publisher PDFs at their original URLs. Download exact authored FreeSewing reference SVGs from signed-in storage. Aaron, Teagan, Sandy, Hortensia and Octoplushy offer new drafts for matching requests with supported parameters. The Worker checks the rendered piece inventory, declared cut geometry, scale and print calibration. The app shows the source, active parameters, any allowance repair, a sheet preview and available metrics.
- Select **Ask ChatGPT** or **Ask Claude** if the account has that provider enabled. The public Worker selects a bounded evidence packet with up to three references. The private Worker uses the existing server-side API credentials, structured response adapters, per-account entitlements and reserved spending. The response can select verified facts, recommend an offered draft or report low confidence. The host verifies IDs and renders original evidence. Geometry comes from deterministic drafting operations.
- Recent activity stores ten timestamped search, draft and explanation entries in the current account's browser workspace. Cloudflare logs statuses, latency, source IDs or usage. Raw briefs, passwords and keys stay out of these logs.

## Data and deployment

The original source JSON, source files and verification report stay in the existing corpus workspace. Its SHA-256 is 0f21f93a8992e2dc5a9c94bdbf29513eaac16218b3aa359a33b5818e1f842c5a. The build packages a compact extraction of the 1,000 records, 362 publisher PDF links and 637 authored SVGs. Octoplushy's reference remains searchable. Its reference cut crosses itself, so the hosted output uses a new draft that checks and repairs the allowance. Publisher PDF copies and private Drive file IDs stay out of hosted assets. [Source corpus](https://drive.google.com/file/d/1TnYxfdzeKPV90dTB8hYs0vDX_Cceb_pz/view) · [FreeSewing use terms](https://freesewing.eu/docs/about/faq/commercial-use/)

Regenerate the hosted index with:

    python scripts/build-corpus-index.py --prototype /path/to/prototype --corpus /path/to/Pattern-corpus.json --inputs /path/to/inputs.jsonl

The pinned assets under public/_pattern-corpus/ pass to the Worker through the existing Vite build. The public Worker requires account verification for search, drafting, assistance and source downloads under /api/corpus/. Direct access to the asset directory is blocked.

Use the existing PRIVATE_DESIGN service binding. Keep OPENAI_API_KEY, ANTHROPIC_API_KEY, the existing Anthropic workspace secret as applicable, trial controls and ledger bindings on the private Worker. The release uses the existing deployment variables and storage. Deploy compatible private code first using the existing manual build trigger, then merge to trigger the public main build. Before this release, public version 57b4413a-4fe3-4a96-abf1-47192477c1c6 and private version 1b1f9018-a102-445e-91aa-93f84e963faf were each at 100%. To roll back, restore the public version first and then the private version. Preserve its accounts, usage and billing storage.

## Quality checks and boundaries

Run:

    npm test
    npm run lint
    npm run build
    node scripts/corpus-worker-e2e.mjs

The Worker test exercises account enforcement, signed-in corpus matching, downloads, a measured SVG, both structured provider adapters and rejected evidence IDs. For an authorized isolated test with actual providers, use the existing API environment variables and run:

    NODE_USE_ENV_PROXY=1 node scripts/corpus-worker-e2e.mjs --live-providers

Unreviewed PDF vector roles and named stitch lengths are often missing. An original publisher's file can have its own print settings, grading and user terms. A score describes the available digital evidence for a reference. Body fit, fabric behavior and physical construction remain outside that score. Corpus adaptations currently produce one full-scale SVG sheet from an eligible preset. The Drafting Studio continues to provide its own PDF and SVG workflows. Requests outside supported preset parameters can still retrieve source patterns. Production confirmation belongs in the release PR with the exact Worker version and browser reports.
