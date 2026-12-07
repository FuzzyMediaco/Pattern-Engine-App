# Sewing CAD kernel verification

The [original 60-case corpus](../open-cad/briefs.json) and its [0/60 results](../open-cad/results.json) remain the release baseline. The [per-case failure triage](baseline-triage.json) assigns each case one primary blocker. It tracks earlier provider or wire errors separately. Seam length, garment fit, physical sewability and resemblance have separate quality checks.

| Historical primary blocker | Cases |
| --- | ---: |
| Missing construction operation or physical evidence | 11 |
| Graph connectivity or edge registration | 22 |
| Numerical or geometric constraint | 22 |
| Clarification or conflicting requirements | 5 |

## Candidate quality checks

Local checks passed 245 tests, strict application and Worker TypeScript checks, the production build, all 50 historical briefs and 2,640 parameter trials. The Cloudflare branch build passed. Account billing prevented GitHub Actions from starting. [Hosted check run](https://github.com/FuzzyMediaco/Pattern-Engine-App/actions/runs/47143620791)

The original and revised organizer panels are deterministic CAD fixtures. They were authored to exercise curved boundaries and attached components. Their results are outside the independent release score. Both keep a 240 mm finished top run. The measured A4 cut depth changes from 174.781 mm to 197.264 mm. The revision changes the lower panel curve and preserves the patch pocket geometry, registered access and three placement seams.

- [Desktop assembly](examples/panel-desktop.webp) and [phone revision](examples/panel-phone-revision.webp) and [phone export](examples/panel-phone-export.webp)
- [Original cutting SVG](examples/panel-original.svg) and [revised cutting SVG](examples/panel-revised.svg)
- [Original A4 PDF](examples/panel-original-a4.pdf) and [revised A4 PDF](examples/panel-revised-a4.pdf)
- [Browser results, measurements and geometry comparison](examples/verification.json)
- [Real inference transcript summaries](inference-results.json)

Chromium desktop and phone-sized Chromium and Firefox signed into a local account fixture, imported the generated project, opened its assembly view and downloaded PDF and SVG. The desktop fixture saved, reloaded and reopened the project. The two SVG downloads matched byte-for-byte. The Worker fixture exercises real Workerd authorization, the checkpoint, an invalid measured proposal, repair, the physical evidence audit and duplicate or canceled requests with synthetic provider responses. Production checks used the public account and asset endpoints.

The print harness compared actual painted vector geometry and raster bounds from Letter, A4 and A0 PDFs with the canonical SVG and checked the printed calibration marks. The physical sewing and worn-fit status is unverified.

## Reproduce

```bash
npx tsx scripts/cad-kernel-fixtures.ts /tmp/pattern-kernel-fixtures.json
for paper in letter a4 a0; do
  npm run campaign -- --fixture-file /tmp/pattern-kernel-fixtures.json --skip-sweep --strict --paper "$paper" \
    --output "/tmp/pattern-kernel-proof/$paper" --reports "/tmp/pattern-kernel-proof/$paper/reports"
done
```

In separate shells, use the compiled studio and browser check.

```bash
npm run build
npm run preview -- --port 3077
python scripts/verify-cad-kernel-browser.py --artifacts /tmp/pattern-kernel-proof
```

For a live model rerun, use the existing local budget harness. Keep the results and receipts for separate runs in separate directories. Use Anthropic's configured workspace ID when exercising that adapter.

```bash
npx tsx scripts/evaluate-open-cad.ts --kernel --provider openai --ids 19,25,47,52 \
  --max-usd 10 --concurrency 2 --references docs/qa/open-cad/references --out /tmp/pattern-kernel-inference
```

The connection may need Node's standard `NODE_USE_ENV_PROXY=1` setting in a proxy-backed cloud environment. The figure of $10 is a benchmark ceiling, including open reservations. Keep the shared authorization and spend accounting in place.
