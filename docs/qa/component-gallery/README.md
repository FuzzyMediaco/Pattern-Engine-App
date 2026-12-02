# Component drafting gallery

The workbench demonstration starts with a measured 280 mm to 170 mm tapered wall with 240 mm axial length and a separate round cap. The original screenshots are from the earlier release. The current reproduction checks run against the signed-in website.

| Stage | Desktop light | Desktop dark | Phone light | Phone dark |
| --- | --- | --- | --- | --- |
| Configure | [1440 px](1440-light-workbench.webp) | [1440 px](1440-dark-workbench.webp) | [390 px](390-light-workbench.webp) | [390 px](390-dark-workbench.webp) |
| Cutting sheets | [1440 px](1440-light-cutting.webp) | [1440 px](1440-dark-cutting.webp) | [390 px](390-light-cutting.webp) | [390 px](390-dark-cutting.webp) |
| Assembly preview | [1440 px](1440-light-assembly.webp) | [1440 px](1440-dark-assembly.webp) | [390 px](390-light-assembly.webp) | [390 px](390-dark-assembly.webp) |

The first pages show the calibrated layout. The sewing guide highlights the actual stitch span on the pieces used in that step. [Letter calibration](letter-calibration.webp) · [Actual printed cutting tile](letter-pattern-tile.webp) · [Illustrated stitch step](stitch-step.webp) · [Six-gore assembly approximation](ellipsoid.webp)

## Reproduce

```sh
npm ci
python3 -m pip install -r scripts/requirements-campaign.txt
python3 -m playwright install chromium firefox
npm run build
# Start npm run preview in a second terminal before the browser check.
python3 scripts/component-preview-check.py http://localhost:3000/ --out artifacts/component-lab/ui
for paper in letter a4 a0; do
  npm run campaign -- --fixture-file docs/qa/component-lab-fixtures.json --paper "$paper" \
    --skip-sweep --strict --output "artifacts/component-lab/$paper" \
    --reports "artifacts/component-lab/$paper/reports"
done
```

Each fixture writes its brief, editable project, SVG, tiled PDF, tech pack and independent print measurements. The previous generator can be reproduced by providing `--source` with a detached checkout of `3789249`. Run the standard 50-brief campaign separately for the legacy recipes and use `component-baseline-fixtures.json` for the two remaining families. [Architecture and baseline audit](../../architecture/2026-12-02-component-engine.md) · [Measured results](../component-lab-results.json)
