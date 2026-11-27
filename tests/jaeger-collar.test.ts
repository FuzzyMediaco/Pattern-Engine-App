import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { catalogAnnotation } from '../src/local/catalogDrawing';
import { draftCatalogPattern } from '../src/local/catalog';
import { declareJaegerCollar } from '../src/local/catalogJaegerCollar';
import { GraphBuilder } from '../src/local/graphBuilder';
import { buildIntakeSpec } from '../src/local/intake';
import type { ConstructionRef } from '../src/types/pattern';

const bodies = JSON.parse(
  readFileSync(new URL('../docs/qa/campaign-bodies.json', import.meta.url), 'utf8'),
) as Record<string, Record<string, number>>;

test('Jaeger collar walks the shell and lined neck on both wearer profiles', () => {
  for (const [profile, measurements] of Object.entries(bodies)) {
    const spec = { ...buildIntakeSpec('jaeger', '', 'cm'), measurements };
    const bundle = draftCatalogPattern(spec)!;
    const graph = new GraphBuilder(bundle.pieces, bundle.techPack.assemblySteps, spec, profile);
    declareJaegerCollar(graph);
    assert.deepEqual(graph.data.blockers, []);
    assert.equal(graph.data.joins.length, 21);
    for (const { id, a, b } of graph.data.joins) {
      assert.ok(Math.abs(graph.length(a) - graph.length(b)) <= 1.5, profile + ' ' + id);
    }
    const all = [
      ...graph.data.joins.flatMap((join) => [join.a, join.b]),
      ...graph.data.finishes.map((finish) => finish.ref),
    ];
    for (const name of ['Collar', 'Collar Stand', 'Under Collar', 'Under Collar canvas']) {
      const piece = bundle.pieces.find((p) => p.name === name)!;
      assert.equal(piece.cutQty, 1);
      assert.equal(piece.cutOnFold, false);
      if (name === 'Collar') {
        const rollLine = catalogAnnotation(piece, ['stroke-sm', 'dashed'], 2);
        assert.equal(rollLine.length, 3);
        assert.ok(rollLine[1].x > Math.min(rollLine[0].x, rollLine[2].x));
        assert.ok(rollLine[1].x < Math.max(rollLine[0].x, rollLine[2].x));
      }
      const intervals = all
        .filter(
          (ref): ref is Extract<ConstructionRef, { kind: 'rim' }> =>
            ref.kind === 'rim' && ref.piece === piece.pieceKey,
        )
        .sort((a, b) => a.start - b.start);
      let end = 0;
      for (const ref of intervals) {
        assert.ok(Math.abs(ref.start - end) < 1e-6, name + ' has a skipped or doubled boundary');
        end = ref.end;
      }
      assert.equal(end, piece.verticesMm.length);
    }
  }
});
