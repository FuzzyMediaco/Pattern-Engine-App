# Pattern Engine online-only release — December 2, 2026

The owner moved Pattern Engine to [patternengine.app](https://patternengine.app/) and asked to retire the downloadable app, require an account for studio access, and verify login and subscription readiness. Pattern project JSON, SVG and printable PDF exports remain available after sign-in.

## Application access

- DNS is delegated from Porkbun to `aiden.ns.cloudflare.com` and `anahi.ns.cloudflare.com`. Cloudflare serves `patternengine.app` through the `pattern-engine` Worker. The `www` hostname redirects to the apex.
- `worker/index.ts` requires a live session for `/studio-assets/`, including the drafting Web Worker. Anonymous visitors can load the sign-in page. The old Workers hostname redirects page requests to the apex and rejects account requests made to the old origin. Production preview URLs and the backend Worker's public host are disabled.
- `src/components/AccountGate.tsx` mounts the workspace after verifying the account. It checks active sessions again, responds to sign-out from another tab, and returns to the sign-in gate if it loses the connection or the session expires. The studio still drafts locally while signed in. Saved project data remains scoped to the account and browser. Project files can transfer existing work between browser origins.
- The build and CI no longer produce a standalone HTML app or installable PWA. Archived standalone GitHub Actions artifacts were removed. The old download returns HTTP 410. `public/sw.js` removes the previous studio's caches and unregisters the old service worker when the browser reconnects. Files people already downloaded are outside the site's control.

## Verification and deployment

- Run `npm run lint`, `npm test`, `npm run build`, `node scripts/check-online-studio.mjs`, and `node scripts/account-worker-e2e.mjs`. The last two checks exercise the actual Cloudflare Worker routing and account implementation under workerd.
- `scripts/check-account-browser.py` verifies signup, sign-in, workspace isolation, session revocation, sign-out across tabs, and losing and restoring the connection. `scripts/check-website-build.py` verifies that signed-out visits fetch no studio modules and that Chromium drops a previously installed Workbox copy on reconnect. Hosted browser fixtures also cover project import, voice consent and measured pattern exports.
- Both Workers deploy from the canonical [Pattern-Engine-App](https://github.com/FuzzyMediaco/Pattern-Engine-App) repository. Deploy the private `pattern-engine-provider-trial` executor from the verified commit with its manual native build trigger before merging the public Worker update. Keep `--keep-vars` and preserve the existing Durable Object namespace, model keys, account pepper, and budget receipt. The production native trigger deploys `main`. Verify HTTPS, redirects, anonymous and authenticated session behavior, `/Pattern-Engine.html` and `/sw.js` after the production build.

## Subscriptions

The merchant is SLF Media Group. The owner selected personal-use hosted software (`txcd_10103000`) and the merchant's existing Stripe Tax registrations. Stripe contains the Pattern Engine product `prod_PatternEngineCloudStudio` and all six monthly recurring prices below. Tax is exclusive of the displayed prices. `src/ai/plans.ts` defines the plan allowances. The dedicated Stripe Billing Portal configuration is `bpc_1UiMHpKUWukQY91AGmqJ3pcB`. Production purchasing stays disabled pending a restricted Stripe API key, an endpoint signing secret, the live `STRIPE_PRICE_IDS` map in the private backend, and end-to-end billing verification. See [the production account and billing runbook](../docs/ops/provider-trial-cutover.md#production-account-routing).

| Plan ID | USD per month | Live Stripe price ID |
| --- | ---: | --- |
| `claude-maker` | 11.99 | `price_1UiMMrKUWukQY91AgJC3rDFe` |
| `claude-studio` | 29.99 | `price_1UiMMsKUWukQY91ABHK6hRnN` |
| `claude-pro` | 99.99 | `price_1UiMMtKUWukQY91Au8Km4gdz` |
| `openai-maker` | 9.99 | `price_1UiMMuKUWukQY91AmedfGxOT` |
| `openai-studio` | 24.99 | `price_1UiMMvKUWukQY91A6w7xC05S` |
| `openai-pro` | 79.99 | `price_1UiMMxKUWukQY91AvrKZnF8C` |

1. Securely provision matching sandbox billing credentials and prices. Test subscription acquisition, ledger crediting, renewals, cancellation, and signature verification before allowing real purchases.
2. Provision the restricted live credentials and six verified live price IDs as encrypted configuration in the private Worker. Verify the signing destination at `https://patternengine.app/api/billing/webhook`. Enable checkout only after the merchant configuration and the sandbox flow pass. Verify checkout initiation against the live merchant without submitting a live payment.
3. Confirm the owner's account is claimed using the existing private claim process if still pending. Transfer any prior project data with project JSON when moving between origins.
