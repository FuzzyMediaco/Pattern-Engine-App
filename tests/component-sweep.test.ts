import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildIntakeSpec } from '../src/local/intake';
import { draftLocalPattern } from '../src/local/construction';
import { starterDesign } from '../src/local/developable/starters';
import { branchDesign, loftDesign } from '../src/local/developable/loftDesign';
import { exampleLoft } from '../src/local/developable/loft';
import { fittedSkirt } from '../src/local/developable/fit';
import { exportBlockers } from '../src/utils/exportReadiness';
import { planCuttingLayout } from '../src/local/materialLayout';

Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });

for (const kind of ['cover', 'box', 'pod', 'open loft', 'filled loft', 'branch', 'skirt'] as const) {
  test(`${kind}: 72 deterministic dimensions, materials and skill levels pass cutting and export checks`, () => {
    for (let i = 0; i < 72; i++) {
      const brief = buildIntakeSpec('components', 'component design', 'mm', i % 10 + 1);
      brief.seamAllowanceMm = 5 + i % 8;
      brief.fabricType = ['Canvas', 'Cotton twill', 'Linen'][i % 3];
      if (kind === 'open loft' || kind === 'filled loft') {
        const target = exampleLoft();
        target.sides = [6, 8, 10, 12][i % 4];
        target.stations = target.stations.map((s, j) => ({
          ...s, width: s.width + i * 7 % 65, depth: s.depth + i * 13 % 45,
          height: s.height + j * (i * 11 % 70), across: s.across + j * (i % 9),
        }));
        brief.componentDesign = loftDesign(target, kind === 'filled loft');
      } else if (kind === 'branch') {
        const design = branchDesign();
        design.lofts![0].stations[1].forward += i * 13 % 41;
        design.lofts![0].stations[2].across += i * 19 % 45;
        for (const join of design.joins)
          for (const edge of [join.a, join.b]) if (edge.window) {
            const center = 0.42 + i % 17 / 100;
            edge.window.center = edge.edge === 'left' ? 1 - center : center;
          }
        brief.componentDesign = design;
      } else if (kind === 'skirt') {
        const bodyWaist = 630 + i * 89 % 385;
        brief.componentDesign = fittedSkirt({bodyWaist,bodyHip:bodyWaist+170+i*77%100,
          waistEase:14+i%25,hipEase:42+i%45,length:420+i*43%270,hipDrop:155+i*19%70,
          zipper:225+i%25,confirmed:true});
      } else {
        const design = starterDesign(kind);
        if (kind === 'cover') {
          const wide = 125 + i * 149 % 150, narrow = wide - 4 - i % 61;
          design.panels[0].form = {kind:'frustum',largeDiameter:wide,smallDiameter:narrow,axialLength:140+i*51%260};
          design.panels[1].form = {kind:'circle',diameter:narrow};
        } else if (kind === 'box') {
          design.panels[0].form = {kind:'panel',width:250+i*293%550,height:180+i*389%350,corner:10+i%72/2};
          design.panels[1].form = {kind:'band',profile:'profile',depth:65+i%55};
        } else {
          design.panels[0].form = {kind:'gore',diameter:135+i*77%190,height:170+i*23%230,panels:6};
        }
        brief.componentDesign = design;
      }
      if (kind === 'pod' || kind === 'filled loft' || kind === 'branch')
        brief.fabricType = ['Minky plush', 'Cotton fleece', 'Wool felt'][i % 3];
      const draft = draftLocalPattern(brief);
      assert.deepEqual(exportBlockers(draft), [], `Variant ${i + 1}`);
      for (const layout of planCuttingLayout(draft.pieces)) {
        const stock = draft.pieces.filter(p => (p.materialGroup || p.fabricZone) === layout.zone);
        assert.equal(layout.placements.length, stock.reduce((count, p) => count + p.cutQty, 0));
        const original = planCuttingLayout(stock.map(p => ({...p, geometry:undefined})))[0];
        assert.ok(layout.lengthMm <= original.lengthMm);
        for (const [j, a] of layout.placements.entries()) for (const b of layout.placements.slice(j + 1)) {
          const x = Math.min(a.bounds.right, b.bounds.right) - Math.max(a.bounds.left, b.bounds.left);
          const y = Math.min(a.bounds.bottom, b.bounds.bottom) - Math.max(a.bounds.top, b.bounds.top);
          assert.ok(x <= 1e-6 || y <= 1e-6, `Variant ${i + 1}: overlap in ${layout.zone}`);
        }
      }
    }
  });
}
