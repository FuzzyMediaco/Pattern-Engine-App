# Pattern Engine App architecture modernization — 2026-12-01
## Baseline
package.json, README.md, tsconfig.json, src/local/construction.ts: TypeScript/React/Vite, FreeSewing 4.10.2, Clipper, Three.js, SVG/PDF, Zod, drafting worker, static PWA and self-contained HTML. Existing GraphBuilder, grading, validation and panel joins. Strict mode not enabled in inspected tsconfig. Prior suitability 90/100 qualitative. README identifies this as current hosted repo.
## Direction
Keep local-first architecture; independent product, no compulsory agency portal login. One canonical geometry/measurement graph for 2D, assembly, sewing instructions and true-scale exports. AI interprets intentions; deterministic drafting validates dimensions; never promise physical fit without sample.
## Work packages
- Strict TS and runtime schemas for millimetres, measurements, curves, pieces, grainlines, notches, seam allowances, matching edges and versioned saved projects.
- Expand existing construction graph rather than replacing it; explicit constraints, seam topology, tolerances/ease, grading rules, collision and malformed polygon checks; property tests and known-reference patterns.
- PDF/SVG true-scale validation, A4/Letter/A0 registration/calibration, print round-trip tests, export accessibility. Test physical samples across sizes/materials with sewing experts.
- Improve assembly/drape visualization with optional cloth solver; keep preview distinct from measured fit. Profile workers, use WASM only for costly geometry/cloth hot paths.
- Local optional AI photo/text interpretation with confidence and user-confirmed measurements; privacy-preserving, no fabricated exact geometry from a picture.
- Offline cache/update and project import/export migration tests; validate standalone HTML and hosted PWA parity. Audit older Pattern-Engine repo for missing useful algorithms, tests, licenses; no deletion or archive until dependency reconciliation.
## Acceptance
Identical geometry IDs across outputs; seam mismatches surfaced; calibrated physical print dimensions; old projects load; offline operation tested; no required backend/model dependency. Test and benchmark before selecting any new runtime.

## Delivery and agent instructions
Advisory planning only, owner requested documentation branches, not implementation. Do not merge, deploy, modify live data, credentials, billing, publishing, approved UI or existing production workflows. Start from current main and AGENTS.md/release instructions; compare this review to the actual current code, deployed version and existing functionality; identify exact files, measurements, dependencies, tests and rollback steps. No unverified claim that a feature is missing; avoid duplicate systems. Preserve backwards compatibility and license notices. Use synthetic fixtures, strict contracts, reproducible builds, documented handoffs and evidence-based decisions. Priorities and performance goals are proposed, not measured. Complete and test replacements before production cutover. Keep secrets out of Git. Do not treat this note as authority for implementation.
