import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { isClosedPath } from './campaign-outlines.mjs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { build } from 'esbuild';
import { briefs as campaignBriefs, bodies, cases as campaignCases, groupOf, makeSpec } from './campaign-specs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const option = (key, fallback) => {
  const i = args.indexOf('--' + key);
  return i < 0 ? fallback : args[i + 1];
};
const phase = option('phase', 'after');
const paperFormat = option('paper', 'letter');
if (!['letter', 'a4', 'a0'].includes(paperFormat)) throw new Error('Pick letter, a4 or a0.');
const techPacksOnly = args.includes('--tech-packs-only');
if (!['before', 'after'].includes(phase)) throw new Error('Use --phase before or --phase after.');
const baseline = 'f0c3b8c71f8a9149797be3db1b2f3c087f34a818';
const source = path.resolve(option('source', root));
const fixtureFile = option('fixture-file');
const fixtures = fixtureFile ? JSON.parse(fs.readFileSync(fixtureFile, 'utf8')) : undefined;
if (fixtures && (!Array.isArray(fixtures) || !fixtures.length || fixtures.length > 100 ||
    fixtures.some(f => !/^[A-Z][A-Z0-9-]{1,39}$/.test(f.id) || !f.spec?.constructionId || !f.spec?.objectName) ||
    new Set(fixtures.map(f => f.id)).size !== fixtures.length))
  throw new Error('The fixture file needs 1–100 unique case IDs and confirmed draft specifications.');
if (fixtures && (!args.includes('--skip-sweep') || !option('reports') || !option('output')))
  throw new Error('Supply --skip-sweep, --reports and --output when using an independent fixture file.');
const briefs = fixtures ? fixtures.map(f => ({
  id: f.id, object: f.spec.objectName, construction: f.spec.constructionId, fabric: f.spec.fabricType,
})) : campaignBriefs;
const cases = fixtures ? fixtures.map(f => ({ ...f, path: f.id, slot: 'primary' })) : campaignCases;

const sourceFolder = path.join(source, 'src');
const sourceTree = createHash('sha256');
for (const name of fs.readdirSync(sourceFolder, { recursive: true }).sort()) {
  const target = path.join(sourceFolder, name);
  if (fs.statSync(target).isFile())
    sourceTree.update(
      name.replaceAll(path.sep, '/') +
        '\0' +
        createHash('sha256').update(fs.readFileSync(target)).digest('hex') +
        '\n',
    );
}
const sourceTreeSha256 = sourceTree.digest('hex');
const runtimeFiles = [
  'package-lock.json',
  'archive/pattern-engine/studio/catalog.mjs',
  'archive/pattern-engine/studio/draft.mjs',
  'archive/pattern-engine/studio/shark-fit.mjs',
];
const runtimeSha256 = Object.fromEntries(
  runtimeFiles.map((file) => {
    const resolved = path.join(source, file);
    return [
      file,
      fs.existsSync(resolved) ? createHash('sha256').update(fs.readFileSync(resolved)).digest('hex') : null,
    ];
  }),
);
const stageRoot = path.resolve(option('output', path.join(root, 'artifacts/campaign')));
const output = path.join(stageRoot, phase);
const reportDir = path.resolve(option('reports', path.join(root, 'docs/qa')));
const only = option('only', '').split(',').filter(Boolean);
const selected = cases.filter((r) => !only.length || only.includes(r.id));
const jobs = Number(option('jobs', '3'));
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 8)
  throw new Error('--jobs must be an integer from 1 to 8.');
if (only.some((id) => !briefs.some((brief) => brief.id === id)))
  throw new Error('--only requires known fixture IDs.');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pattern-campaign-'));
const json = (name, value) => fs.writeFileSync(name, JSON.stringify(value, null, 2) + '\n');
const read = (name) => JSON.parse(fs.readFileSync(name, 'utf8'));
function cmd(binary, args, options = {}) {
  const r = spawnSync(binary, args, { stdio: 'inherit', ...options });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(binary + ' exited ' + r.status);
}
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(reportDir, { recursive: true });
const paths = {
  construction: 'src/local/construction.ts',
  exporter: 'src/utils/patternExporter.ts',
  preview: 'src/utils/assemblyPreview.ts',
  gate: 'src/local/constructionGraph.ts',
  readiness: 'src/utils/exportReadiness.ts',
};
async function bundle(entry, target, platform) {
  await build({
    entryPoints: [path.join(root, entry)],
    outfile: target,
    bundle: true,
    format: platform === 'node' ? 'esm' : 'iife',
    platform,
    target: platform === 'node' ? 'node22' : 'chrome120',
    minify: false,
    logLevel: 'warning',
    nodePaths: [path.join(root, 'node_modules')],
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'campaign-implementation',
        setup(b) {
          b.onResolve({ filter: /^campaign:/ }, (args) => {
            const key = args.path.slice(9),
              resolved = path.join(source, paths[key]);
            if (['gate', 'readiness'].includes(key) && !fs.existsSync(resolved))
              return { path: 'unavailable', namespace: 'optional-gate' };
            return { path: resolved };
          });
          b.onLoad({ filter: /.*/, namespace: 'optional-gate' }, () => ({
            contents: 'export const checkConstruction = null, exportBlockers = null;',
          }));
        },
      },
    ],
  });
}
try {
  const rev = spawnSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (phase === 'before' && rev.stdout?.trim() !== baseline)
    throw new Error('Baseline must be the immutable ' + baseline + ' revision; use --source.');
  if (phase === 'before') {
    const changes = spawnSync('git', ['-C', source, 'status', '--porcelain', '--untracked-files=no'], {
      encoding: 'utf8',
    });
    if (changes.stdout.trim()) throw new Error('Baseline checkout has tracked modifications.');
  }
  if (!args.includes('--summarize') && !args.includes('--sweep-only')) {
    const selectedJson = path.join(temp, 'cases.json');
    json(
      selectedJson,
      selected.map((item) => ({ ...item, sourceTreeSha256, runtimeSha256 })),
    );
    const out = path.join(temp, 'browser.js');
    await bundle('scripts/campaign-browser.mjs', out, 'browser');
    cmd('python3', [
      path.join(root, 'scripts/campaign-run-browser.py'),
      selectedJson,
      out,
      output,
      '--jobs',
      String(jobs),
      '--paper', paperFormat,
      ...(techPacksOnly ? ['--tech-packs-only'] : []),
    ]);
  }
  if (!args.includes('--skip-print-check') && !args.includes('--sweep-only') && !techPacksOnly) {
    const queue = selected.filter((item) => {
      const metrics = path.join(output, item.path, 'metrics.json');
      return fs.existsSync(metrics);
    });
    await Promise.all(
      Array.from({ length: Math.min(jobs, 4) }, async () => {
        for (let item; (item = queue.shift());) {
          const dir = path.join(output, item.path),
            m = read(path.join(dir, 'metrics.json'));
          if (!m.files.svg || !m.files.print) continue;
          const out = path.join(dir, 'pdf-measurements.json');
          const methodFile = path.join(root, 'scripts/measure-pattern-pdf.py');
          const hash = createHash('sha256');
          for (const file of [methodFile, m.files.print, m.files.svg, m.files.project])
            hash.update(fs.readFileSync(path.isAbsolute(file) ? file : path.join(dir, file)));
          const evidenceHash = hash.digest('hex');
          if (
            args.includes('--reuse-measurements') &&
            fs.existsSync(out) &&
            read(out).evidenceHash === evidenceHash
          )
            continue;
          await new Promise((resolve, reject) => {
            const child = spawn(
              'python3',
              [
                path.join(root, 'scripts/measure-pattern-pdf.py'),
                '--pdf',
                path.join(dir, m.files.print),
                '--svg',
                path.join(dir, m.files.svg),
                '--project',
                path.join(dir, m.files.project),
                '--output',
                out,
              ],
              { stdio: 'inherit', env: { ...process.env, OPENBLAS_NUM_THREADS: '1', OMP_NUM_THREADS: '1' } },
            );
            child.on('error', reject);
            child.on('exit', (n) =>
              n === 0
                ? resolve()
                : reject(new Error('PDF measurement failed for ' + item.path + ' (' + n + ')')),
            );
          });
          const paper = read(out);
          json(out, { ...paper, evidenceHash });
        }
      }),
    );
  }
  if (!args.includes('--skip-sweep') && !techPacksOnly) {
    const sweepScript = path.join(temp, 'sweep.mjs');
    await bundle('scripts/campaign-sweep.mjs', sweepScript, 'node');
    const families = {};
    for (const b of briefs) (families[b.construction] ??= []).push(makeSpec(b));
    for (const id of ['tracksuit', 'panel']) {
      const sample = makeSpec({ ...briefs[0], construction: id, object: id, profile: 'A' });
      if (id === 'panel') sample.scaleMm = { width: 160, height: 200 };
      families[id] = [sample];
    }
    const filter = option('sweep-families', '').split(',').filter(Boolean);
    if (filter.length) for (const id of Object.keys(families)) if (!filter.includes(id)) delete families[id];
    const count = 80;
    const sweepIn = path.join(temp, 'sweep-input.json');
    json(sweepIn, { families, bodies, count, sourceTreeSha256, runtimeSha256 });
    const threads = Math.min(6, Math.max(1, jobs));
    const shards = Array.from({ length: threads }, (_, i) => path.join(temp, 'sweep-' + i + '.json'));
    await Promise.all(
      shards.map(
        (file, i) =>
          new Promise((resolve, reject) => {
            const child = spawn(process.execPath, [sweepScript, sweepIn, file, String(i), String(threads)], {
              stdio: 'inherit',
            });
            child.on('error', reject);
            child.on('exit', (n) =>
              n === 0 ? resolve() : reject(new Error('Sweep worker ' + i + ' exited ' + n)),
            );
          }),
      ),
    );
    const sweepFile = path.join(reportDir, 'campaign-sweep-' + phase + '.json');
    let familiesMeasured = shards.flatMap(read);
    if (filter.length && fs.existsSync(sweepFile)) {
      familiesMeasured.push(...read(sweepFile).families.filter((f) => !filter.includes(f.construction)));
    }
    familiesMeasured.sort((a, b) => a.construction.localeCompare(b.construction));
    const tallies = Object.fromEntries(
      [
        'attempts',
        'generated',
        'passed',
        'failed',
        'unresolved',
        'unverified',
        'deterministicRepeats',
        'repeatMismatches',
      ].map((k) => [k, familiesMeasured.reduce((n, f) => n + f[k], 0)]),
    );
    json(path.join(reportDir, 'campaign-sweep-' + phase + '.json'), {
      phase,
      method:
        '80 deterministic stratified samples per construction. Nonidentical body and feature inputs. No geometry pass awarded for an absent construction graph.',
      ...tallies,
      families: familiesMeasured,
    });
    if (args.includes('--sweep-only')) console.log('Sweep tallies:', tallies);
    if (args.includes('--strict') && tallies.passed !== tallies.attempts) process.exitCode = 1;
  }
  if (!args.includes('--sweep-only')) {
    const records = briefs.map((brief) => {
      const drafts = cases
        .filter((c) => c.id === brief.id)
        .map((c) => {
          const dir = path.join(output, c.path),
            file = path.join(dir, 'metrics.json');
          if (!fs.existsSync(file)) return { slot: c.slot, status: 'not-run' };
          const m = read(file),
            g = m.metrics;
          let geometrySha256;
          if (g && m.files.project) {
            const p = read(path.join(dir, m.files.project));
            geometrySha256 = createHash('sha256')
              .update(
                JSON.stringify(
                  p.pieces.map((piece) => [
                    piece.pieceKey,
                    piece.pathD,
                    piece.seamAllowancePathD,
                    piece.cutQty,
                  ]),
                ),
              )
              .digest('hex');
            const shapes = new Map(p.pieces.map((piece) => [piece.pieceKey, piece]));
            let changed = false;
            for (const piece of g.pieces) {
              const closed = isClosedPath(shapes.get(piece.key)?.seamAllowancePathD);
              if (closed !== piece.cutClosed) {
                piece.cutClosed = closed;
                changed = true;
              }
            }
            if (changed) json(file, m);
          }
          const printFile = path.join(dir, 'pdf-measurements.json');
          const paper = fs.existsSync(printFile) ? read(printFile) : null;
          const missing = [];
          if (!m.drafted) missing.push('draft');
          if (!g?.gate) missing.push('construction graph inspection');
          for (const format of ['project', 'svg', 'print', 'techPack'])
            if (!m.files[format]) missing.push(format);
          if (!paper) missing.push('exported PDF measurements');
          const failed = [];
          if (g?.gate && !g.gate.passed) failed.push(...g.gate.blockers);
          if (
            g?.pieces.some(
              (p) =>
                !p.finite ||
                !p.cutClosed ||
                p.areaMm2 <= 0 ||
                !Number.isInteger(p.cut) ||
                p.cut < 1 ||
                p.grainMm <= 0,
            )
          )
            failed.push('Finite closed piece area, grainline or cut count failed.');
          if (g?.instructionDanglingKeys.length) failed.push('Instructions reference nonexistent piece IDs.');
          if (g?.unusedPieceKeys.length)
            failed.push('Assembly steps omit pieces: ' + g.unusedPieceKeys.join(', '));
          if (g && !g.guideRewrites.geometryIdentical)
            failed.push('Changing skill level changed the geometry.');
          if (
            g &&
            !(g.guideRewrites.instructionWords[0].words > g.guideRewrites.instructionWords.at(-1).words)
          )
            failed.push('Beginner instructions did not expand beyond the level 10 wording.');
          if (paper && !paper.passed) failed.push('Exported PDF physical checks failed.');
          const status = !m.drafted
            ? 'unresolved'
            : failed.length || Object.keys(m.errors).length
              ? 'failed'
              : missing.length
                ? 'unverified'
                : 'passed';
          return {
            slot: c.slot,
            profile: c.spec.baseSize,
            status,
            errors: m.errors,
            missing,
            failed,
            geometrySha256,
            browserBundleSha256: m.browserBundleSha256,
            techPackSourceTreeSha256: m.techPackSourceTreeSha256,
            sourceTreeSha256: m.sourceTreeSha256 ?? (phase === 'before' ? sourceTreeSha256 : undefined),
            inventory: g?.pieces,
            measuredSeams: g?.seams,
            guide: g?.guideRewrites,
            steps: g?.assemblySteps,
            fabricEstimate: g?.yardage,
            graphCategories: g?.gate?.checks?.reduce((a, v) => {
              const x = (a[v.category] ??= { passed: 0, failed: 0 });
              x[v.passed ? 'passed' : 'failed']++;
              return a;
            }, {}),
            pdf: paper && {
              passed: paper.passed,
              pageCount: paper.pageCount,
              calibration: paper.calibration,
              issues: paper.issues,
              pieceCount: paper.pieces?.length,
              maxVectorPieceErrorMm: Math.max(0, ...(paper.pieces || []).map((p) => p.maxErrorMm || 0)),
              maxRasterPieceErrorMm: Math.max(0, ...(paper.pieces || []).map((p) => p.rasterMaxErrorMm || 0)),
            },
            artifacts: [
              'brief.json',
              ...Object.values(m.files),
              ...(paper ? ['pdf-measurements.json'] : []),
            ].map((f) => phase + '/' + c.path + '/' + f),
            metrics: phase + '/' + c.path + '/metrics.json',
          };
        });
      if (
        drafts.length === 2 &&
        drafts[0].geometrySha256 &&
        drafts[0].geometrySha256 === drafts[1].geometrySha256
      ) {
        for (const d of drafts) {
          d.status = 'failed';
          d.failed.push('Different body measurements produced identical contours.');
        }
      }
      return {
        id: brief.id,
        group: fixtures ? 'Supplemental' : groupOf(brief.id),
        object: brief.object,
        construction: brief.construction,
        level: cases.find((c) => c.id === brief.id).spec.proficiencyLevel,
        fabric: brief.fabric,
        status: drafts.every((d) => d.status === 'passed')
          ? 'passed'
          : drafts.some((d) => d.status === 'unresolved')
            ? 'unresolved'
            : drafts.some((d) => d.status === 'failed')
              ? 'failed'
              : 'unverified',
        drafts,
      };
    });
    const result = {
      phase,
      baseRevision: rev.stdout?.trim(),
      sourceTreeSha256s: [
        ...new Set(records.flatMap((row) => row.drafts.map((d) => d.sourceTreeSha256).filter(Boolean))),
      ],
      briefCount: records.length,
      independentSizeRuns: cases.length,
      counts: records.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {}),
      records,
    };
    json(path.join(reportDir, 'campaign-' + phase + '.json'), result);
    const beforeFile = path.join(reportDir, 'campaign-before.json'),
      afterFile = path.join(reportDir, 'campaign-after.json');
    if (phase === 'after' && fs.existsSync(beforeFile)) {
      const before = read(beforeFile),
        after = read(afterFile);
      const refFile = path.join(reportDir, 'reference-scores.json');
      const comparisons = new Map(
        (fs.existsSync(refFile) ? read(refFile).records : []).map((row) => [row.id, row]),
      );
      json(path.join(reportDir, 'campaign-results.json'), {
        beforeRevision: before.baseRevision,
        afterBase: after.baseRevision,
        before: before.counts,
        after: after.counts,
        results: records.map((r, i) => ({
          id: r.id,
          object: r.object,
          construction: r.construction,
          group: r.group,
          before: before.records[i].status,
          after: r.status,
          referenceComparison: comparisons.get(r.id) ?? null,
          beforeData: 'campaign-before.json#/records/' + i,
          afterData: 'campaign-after.json#/records/' + i,
        })),
      });
    }
    console.log(phase, result.counts, 'written to', reportDir);
    if (args.includes('--strict') && !records.every((r) => r.status === 'passed')) process.exitCode = 1;
  }
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
