import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../scripts/campaign-specs.mjs';
import { draftLocalPattern } from '../src/local/construction.ts';
import { checkConstruction } from '../src/local/constructionGraph.ts';
import { exportBlockers } from '../src/utils/exportReadiness.ts';

test('tailored jacket includes its actual shell, lining, bias canvas and collar felt in both measured bodies', () => {
  for (const brief of cases.filter((c) => c.id === 'C05')) {
    const bundle = draftLocalPattern(brief.spec),
      byName = (name) => bundle.pieces.find((p) => p.name === name);
    assert.deepEqual(exportBlockers(bundle), []);
    for (const name of ['Front canvas', 'Chest Piece', 'Under Collar canvas']) {
      const canvas = byName(name);
      assert.equal(canvas.fabricZone, 'Interfacing');
      assert.equal(canvas.seamAllowancePathD, canvas.pathD);
      assert.match(canvas.catalogDrawing.cutInstructions, /without seam allowance/);
    }
    for (const name of ['Back', 'Side', 'Topsleeve', 'Undersleeve']) {
      const first = byName(name),
        lining = byName(name + ' lining');
      assert.equal(lining.cutQty, 2);
      assert.equal(lining.mirror, true);
      assert.equal(lining.fabricZone, 'Lining');
      assert.equal(first.pathD, lining.pathD);
    }
    assert.equal(byName('Under Collar').fabricZone, 'Contrast');
    assert.equal(byName('Chest Pocket Bag').cutQty, 1);
    assert.equal(byName('Inner Pocket Bag').cutQty, 1);
    assert.equal(byName('Inner Pocket Welt').cutQty, 2);
    const bk = byName('Back'),
      bottom = (pts) => Math.max(...pts.map((p) => p.y));
    assert.ok(
      Math.abs(
        bottom(bk.seamAllowanceVerticesMm) - bottom(bk.verticesMm) - 3 * bundle.seamAllowanceMm,
      ) < 0.5,
    );
    const graph = bundle.constructionGraph.sizes[0];
    assert.ok(
      graph.joins.some(
        (j) =>
          j.id.includes('armhole') && j.easeRatio > 1 && j.insertion.includes('above the pitch'),
      ),
    );
    assert.ok(graph.joins.some((j) => j.id.includes('facing and lining pocket extension')));
    assert.ok(new Set(bundle.pieces.map((p) => p.fabricZone)).size === 4);
    const wrong = structuredClone(bundle);
    wrong.pieces.find((p) => p.name === 'Side lining').cutQty = 1;
    assert.equal(checkConstruction(wrong).passed, false);
  }
});
