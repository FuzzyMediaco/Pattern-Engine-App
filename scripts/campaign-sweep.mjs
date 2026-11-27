import { isClosedPath } from './campaign-outlines.mjs';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { draftLocalPattern } from 'campaign:construction';
import { exportBlockers } from 'campaign:readiness';

const [inputFile, outputFile, indexText, totalText] = process.argv.slice(2);
const { families, bodies, count, sourceTreeSha256, runtimeSha256 } = JSON.parse(
  fs.readFileSync(inputFile, 'utf8'),
);
const shard = Number(indexText),
  shards = Number(totalText);
const strata = Object.keys(families).sort();
const result = [];
const bundleFingerprint = createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex');
const round = (n) => Math.round(n * 10) / 10;
function fractional(seed, multiplier) {
  return ((seed * multiplier + 13) % count) / (count - 1);
}
function specFor(id, i) {
  const samples = families[id];
  const spec = structuredClone(samples[i % samples.length]);
  // Permuted strata sample different width/height/SA combinations without randomness.
  const a = fractional(i, 19),
    b = fractional(i, 41),
    c = fractional(i, 53);
  const x = 0.8 + 0.43 * a,
    y = 0.8 + 0.43 * b;
  spec.scaleMm.width = round(spec.scaleMm.width * x);
  spec.scaleMm.height = round(spec.scaleMm.height * (id === 'triangle-ball' ? x : y));
  if (spec.scaleMm.depth) spec.scaleMm.depth = round(spec.scaleMm.depth * (0.83 + 0.33 * c));
  if (spec.measurements) {
    const t = -0.1 + 1.2 * a;
    spec.measurements = Object.fromEntries(
      Object.entries(bodies.A).map(([key, one]) => {
        const linear = one + t * (bodies.B[key] - one);
        return [key, round(key === 'shoulderSlope' ? linear + (b - 0.5) * 2 : linear * (0.988 + 0.024 * b))];
      }),
    );
  }
  spec.proficiencyLevel = [1, 4, 7, 10][i % 4];
  spec.options.fabricWidthMm = round(1350 + 300 * c);
  if (id === 'glove') spec.seamAllowanceMm = 3 + (i % 3);
  else if (spec.seamAllowanceMm <= 15) spec.seamAllowanceMm = round(spec.seamAllowanceMm * (0.85 + 0.3 * c));
  if (['hi', 'octoplushy'].includes(id)) spec.options.size = round(66 + 60 * a);
  if (id === 'octopus') {
    spec.options.gores = 4 + (i % 9);
    spec.options.limbs = 4 + ((i * 5) % 9);
  }
  if (id === 'roll') spec.options.slotCount = 4 + (i % 8);
  if (id === 'panel') {
    const { width, height } = spec.scaleMm;
    const panel = { shape: 'rectangle', width, height, count: 1, edgeTreatments: { 0: 'opening' } };
    spec.customPieces = [
      { ...panel, name: 'Front' },
      { ...panel, name: 'Back' },
    ];
    spec.panelJoins = [
      { a: 0, edgeA: 1, b: 1, edgeB: 3 },
      { a: 0, edgeA: 2, b: 1, edgeB: 2 },
      { a: 0, edgeA: 3, b: 1, edgeB: 1 },
    ];
  }
  return spec;
}
function fingerprint(p) {
  return createHash('sha256')
    .update(
      JSON.stringify(
        p.pieces.map((x) => [x.pieceKey, x.pathD, x.seamAllowancePathD, x.gradedContours, x.cutQty]),
      ),
    )
    .digest('hex');
}
function finite(p) {
  return (
    !!p.pieces.length &&
    p.pieces.every(
      (x) =>
        x.verticesMm.length >= 3 &&
        x.verticesMm.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y)) &&
        x.widthMm > 0 &&
        x.heightMm > 0 &&
        Number.isInteger(x.cutQty) &&
        x.cutQty > 0 &&
        isClosedPath(x.pathD),
    )
  );
}
for (const [familyIndex, id] of strata.entries()) {
  if (familyIndex % shards !== shard) continue;
  const entry = {
    construction: id,
    sweepBundleSha256: bundleFingerprint,
    sourceTreeSha256,
    runtimeSha256,
    attempts: count,
    generated: 0,
    passed: 0,
    failed: 0,
    unresolved: 0,
    unverified: 0,
    deterministicRepeats: 0,
    repeatMismatches: 0,
    range: {},
    failureReasons: {},
    firstExamples: [],
    sampleResults: '',
    inputFingerprint: '',
  };
  const inputs = createHash('sha256');
  for (let i = 0; i < count; i++) {
    const spec = specFor(id, i);
    inputs.update(JSON.stringify(spec));
    for (const [k, v] of Object.entries({
      ...spec.scaleMm,
      ...spec.measurements,
      seamAllowanceMm: spec.seamAllowanceMm,
    })) {
      const old = entry.range[k] || [Infinity, -Infinity];
      entry.range[k] = [Math.min(old[0], v), Math.max(old[1], v)];
    }
    const failed = [];
    let status;
    try {
      const p = draftLocalPattern(spec);
      entry.generated++;
      if (!finite(p)) failed.push('Nonfinite or nonpositive outline / count.');
      if (i === 0 || i === Math.floor(count / 2)) {
        entry.deterministicRepeats++;
        if (fingerprint(draftLocalPattern(spec)) !== fingerprint(p)) {
          entry.repeatMismatches++;
          failed.push('Contour replay mismatch.');
        }
      }
      if (exportBlockers) {
        // This includes the construction graph plus the actual print/source outline agreement.
        failed.push(...exportBlockers(p));
        status = failed.length ? 'failed' : 'passed';
      } else {
        if (!p.validation.passed) failed.push('Baseline engine reports failed piece validation.');
        status = failed.length ? 'failed' : 'unverified';
      }
    } catch (err) {
      failed.push(String(err.message || err));
      status = 'unresolved';
    }
    entry[status]++;
    entry.sampleResults += { passed: 'P', failed: 'F', unresolved: 'R', unverified: 'U' }[status];
    for (const reason of new Set(failed)) {
      const key = reason.replace(/-?\d+(\.\d+)?/g, '#');
      entry.failureReasons[key] = (entry.failureReasons[key] || 0) + 1;
    }
    if (failed.length && entry.firstExamples.length < 3)
      entry.firstExamples.push({ sample: i, issues: failed, spec });
  }
  entry.inputFingerprint = inputs.digest('hex');
  result.push(entry);
  fs.writeFileSync(outputFile, JSON.stringify(result));
  console.log(
    'sweep',
    id,
    entry.generated + '/' + count,
    'generated,',
    entry.passed,
    'fully checked,',
    entry.failed,
    'failed',
  );
}
