# Pattern Engine 3 deployment

Production is the Cloudflare Worker `pattern-engine` in the owner's connected account, at https://pattern-engine.fuzzymedia.workers.dev/. The old Grok-hosted copy is a separate deployment and is not controlled by this release.

## Build

```sh
npm ci
npm run build
npm test
```

To stamp a known pushed source revision, set `PATTERN_SOURCE_SHA` to that full commit SHA before `npm run build`. The value is provenance, not a credential. `dist/build-manifest.json` contains output hashes.

## Worker upload

Upload `dist/worker.mjs` as an ES module through the authenticated Cloudflare Worker upload API. Multipart metadata:

```json
{
  "main_module": "worker.mjs",
  "compatibility_date": "2026-11-16",
  "compatibility_flags": ["nodejs_compat"],
  "limits": {"cpu_ms": 60000},
  "observability": {
    "enabled": true,
    "logs": {"enabled": true, "invocation_logs": true, "head_sampling_rate": 1},
    "traces": {"enabled": true, "head_sampling_rate": 0.1}
  }
}
```

No secrets, credentials, D1, KV, R2 or other bindings are required. Enable the existing account's workers.dev subdomain for this script. Do not modify unrelated Workers or DNS. Read the returned deployment identifier and verify `/api/health`, the application, the standalone download and real PDF requests after upload.

The release build excludes the internal responsive fixture. `PATTERN_QA_LAYOUT=1 npm run build` temporarily includes `/_test/layout` for viewport checks; omit that variable in production.

## Endpoints

| Method/path | Output |
| --- | --- |
| GET / | Working browser application |
| GET /download/pattern-engine.html | Complete standalone app attachment |
| GET /api/health | Version, source revision and engine capabilities |
| GET /api/catalog | Supported constructions, options and required measurements |
| POST /api/preview | Calculated vector geometry JSON |
| POST /api/pattern | Real vector PDF attachment |

POST requests use Content-Type application/json. Lengths are millimetres, including when `units` requests an inch display. Example:

```json
{"design":"tote","title":"My tote","paper":"letter","format":"tiled","sa":10,"measurements":{},"options":{"width":350,"height":360,"depth":100,"strapLength":650}}
```

Clothing requests must supply the exact measurements returned by the catalog. Missing body dimensions are never filled from a model or size chart. Local browser generation uses the same implementation without POST requests.
