import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { draftCatalogPattern } from '../src/local/catalog';
import { declareJaegerPockets } from '../src/local/catalogJaegerPockets';
import { GraphBuilder } from '../src/local/graphBuilder';
import { buildIntakeSpec } from '../src/local/intake';

const profiles = JSON.parse(
  readFileSync(
    new URL('../docs/qa/campaign-bodies.json', import.meta.url),
    'utf8',
  ),
) as Record<string, Record<string, number>>;

test('jacket pockets close their own walls and attach to the marked host panels on each measured size', () => {
  for (const [label, measurements] of Object.entries(profiles)) {
    const spec = { ...buildIntakeSpec('jaeger', '', 'cm'), measurements };
    const bundle = draftCatalogPattern(spec)!;
    const graph = new GraphBuilder(
      bundle.pieces,
      bundle.techPack.assemblySteps,
      spec,
      label,
    );
    declareJaegerPockets(graph);
    assert.deepEqual(graph.data.blockers, []);
    for (const j of graph.data.joins) {
      assert.ok(
        Math.abs(graph.length(j.a) - graph.length(j.b)) <= 1.5,
        label + ' ' + j.id,
      );
    }
    for (const j of graph.data.joins.filter((j) =>
      j.id.includes('hand close turning gap'),
    )) {
      assert.ok(Math.abs(graph.length(j.a) - 50) < 0.01);
    }
    for (const copy of [0, 1]) {
      const marks = graph.data.joins.filter((j) =>
        j.id.startsWith('Patch ' + (copy + 1) + ' attachment'),
      );
      assert.deepEqual(
        new Set(marks.map((j) => graph.p(j.b.piece).name)),
        new Set(['Front', 'Side']),
      );
      assert.ok(marks.every((j) => j.b.copy === copy && j.b.kind === 'line'));
    }
    const inner = graph.data.joins.filter((j) =>
      j.id.startsWith('Inside bag to welt'),
    );
    assert.equal(inner.length, 2);
    assert.equal(new Set(inner.map((j) => j.b.copy)).size, 2);
    assert.equal(new Set(inner.map((j) => j.a.copy)).size, 1);
  }
});
