import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../scripts/campaign-specs.mjs';
import { draftLocalPattern } from '../src/local/construction.ts';
import { techPackLayoutPanels } from '../src/utils/techPackLayout.ts';
import { locateRef } from '../src/local/graphBuilder.ts';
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
    for (const name of ['Side', 'Side lining']) {
      const s = byName(name);
      assert.equal(s.grainlineStart.x, s.grainlineEnd.x);
      assert.ok(s.grainlineStart.y - s.grainlineEnd.y > 40);
    }
    const bk = byName('Back'),
      bottom = (pts) => Math.max(...pts.map((p) => p.y));
    assert.ok(
      Math.abs(
        bottom(bk.seamAllowanceVerticesMm) - bottom(bk.verticesMm) - 3 * bundle.seamAllowanceMm,
      ) < 0.5,
    );
    const panels = techPackLayoutPanels(bundle, 183.9);
    assert.ok(panels.length >= 4);
    for (const panel of panels) {
      assert.ok(panel.key.length > 0 && panel.key.length <= 10);
      const font = Number(panel.diagram.match(/font-size="([0-9.]+)"/)[1]);
      const cloth = Number(panel.diagram.match(/viewBox="0 0 ([0-9.]+)/)[1]);
      assert.ok((font * 183.9) / cloth >= 3.2);
    }
    for (const p of bundle.pieces) {
      for (let i = 1; i <= p.cutQty; i++)
        assert.ok(
          panels.some((pn) =>
            pn.key.some((k) => k.includes(p.name + ' · copy ' + i + ' of ' + p.cutQty)),
          ),
        );
    }
    const graph = bundle.constructionGraph.sizes[0];
    assert.ok(
      graph.joins.some(
        (j) =>
          j.id.includes('armhole') && j.easeRatio > 1 && j.insertion.includes('above the pitch'),
      ),
    );
    assert.ok(graph.joins.some((j) => j.id.includes('left front neck') && j.b.copy === 0));
    assert.ok(graph.joins.some((j) => j.id.includes('right front neck') && j.b.copy === 1));
    // At an off-centre registration point the same-direction ruling must land at the
    // same physical location, even if the two independently cut copies share a name.
    const returns = graph.joins.filter(
      (j) =>
        j.id.includes('hem return') || j.id.includes('cuff return') || j.id.includes('vent facing'),
    );
    assert.ok(returns.length >= 12);
    for (const join of returns) {
      const pair = [join.a, join.b].map((ref, i) => {
        const p = bundle.pieces.find((p) => p.pieceKey === ref.piece);
        return locateRef(ref, p, i && join.orientation === 'opposite' ? 0.77 : 0.23).point;
      });
      const span = Math.hypot(pair[0].x - pair[1].x, pair[0].y - pair[1].y);
      // The independently normalised front lining has a different local origin.
      if (!join.id.includes('front hem return'))
        assert.ok(span < 0.1, join.id + ' has mismatched ends.');
      assert.equal(join.orientation, 'same', join.id);
    }
    assert.equal(
      graph.joins.find((j) => j.id === 'left shell lower front side panel').orientation,
      'opposite',
    );
    assert.equal(
      graph.joins.find((j) => j.id === 'left shell lower back side panel').orientation,
      'same',
    );
    for (const join of graph.joins.filter((j) =>
      /Patch .* (attachment|mouth|lining|lined side)/.test(j.id),
    ))
      assert.equal(join.orientation, 'same', join.id);
    assert.ok(graph.joins.some((j) => j.id.includes('facing and lining pocket extension')));
    assert.ok(new Set(bundle.pieces.map((p) => p.fabricZone)).size === 4);
    const wrong = structuredClone(bundle);
    wrong.pieces.find((p) => p.name === 'Side lining').cutQty = 1;
    assert.equal(checkConstruction(wrong).passed, false);
  }
});
