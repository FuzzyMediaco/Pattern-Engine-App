# Confirmed measurement scope

The universal sewing engine evaluation found a project whose detachable trim was described as 20 mm wide. The browser treated that number as the finished width of the entire object. The same brief described a 240 mm overall height and a 120 mm body section. That second height could override the first. Either false lock could make an otherwise workable project impossible to draft.

`src/ai/client.ts` now keeps measurements in additive construction clauses out of the project envelope. An overall dimension can still be supplied explicitly or corrected later. Approximate dimensions and ranges remain available in the full conversation for the model to interpret. Existing dimension locks, draft files and the Worker request format are preserved. `tests/cloud-design.test.ts` covers the failing scenario, unrelated hardware sizes, range handling and explicit corrections.

The isolated release branch is `codex/confirmed-measurement-scope`. Release it through the existing GitHub-to-Cloudflare public Worker build. The provider Worker needs no schema or configuration change. Verify that the custom domain remains signed-out by default and that the public deployment identifies the accepted GitHub commit. To roll back this release, redeploy the prior public Worker version `cd43f48d-c46a-4b59-bc9e-1ab38e87cca0` through Cloudflare's Workers Deployments view. Account and usage durable objects should be retained.

The full CAD implementation is tracked in PR #12 and remains subject to the unfamiliar-object quality evaluation. Its separate handoff records the engine, measurements, live model evidence and the physical sewing work required. [CAD PR and evaluation](https://github.com/FuzzyMediaco/Pattern-Engine-App/pull/12)
