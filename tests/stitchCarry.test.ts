import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { measureRef } from '../src/local/graphBuilder';
import { exportBlockers } from '../src/utils/exportReadiness';
import { carryLayout, carryBlockers } from '../src/stitch/carry';
import { carryClips } from '../src/stitch/carryLayout';
import { carryAssembly } from '../src/stitch/carryAssembly';
import { localDesign } from '../src/atelier/localDesign';
import { routeDefault, baysDefault } from '../src/stitch/actions';
import { emptyPlan, type StitchPlan } from '../src/stitch/plan';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
function draftSpec(
  insert: Partial<StitchPlan>,
  kind: 'backpack' | 'tote' | 'pouch' = 'backpack',
): ConfirmedDraftSpec {
  return {
    constructionId: kind,
    category: 'Bags',
    sourceType: 'prompt',
    objectName: 'Travel organiser',
    fabricType: 'canvas',
    primaryColor: '#173C41',
    subSilhouette: 'Boxed',
    unitSystem: 'mm',
    targetDimensionsSummary: '460 × 430 × 180 mm',
    scaleMm: { width: 460, height: 430, depth: 180 },
    gradingStyle: 'single-size',
    baseSize: 'Custom',
    closures: ['zipper'],
    features: ['lining'],
    seamAllowanceMm: 10,
    additionalNotes: '',
    stitch: { ...emptyPlan(), ...insert },
  };
}
test('connector envelope drives two layered port openings and the practice cuts', () => {
  for (const [plugWidthMm, plugHeightMm] of [
    [14, 8],
    [13, 13],
    [10, 22],
  ]) {
    const spec = draftSpec({ route: { ...routeDefault(), plugWidthMm, plugHeightMm } });
    const pattern = draftLocalPattern(spec),
      graph = pattern.constructionGraph!.sizes[0];
    assert.deepEqual(exportBlockers(pattern), []);
    const openings = graph.joins.filter((j) => j.id.startsWith('Exit rectangle'));
    assert.equal(openings.length, 2);
    for (const j of openings) {
      assert.equal(j.a.kind, 'line');
      assert.equal(j.b.kind, 'line');
      for (const r of [j.a, j.b])
        if (r.kind === 'line') {
          const [a, b, c] = r.points;
          assert.equal(b.x - a.x, plugWidthMm + 8);
          assert.equal(c.y - b.y, plugHeightMm + 8);
        }
    }
    const { patchW, patchH, slotW, slotH, leadMm, bendMm, serviceMm, pathMm, slackMm } =
      carryLayout(spec).route!;
    const clips = carryClips(patchW / 2, patchH / 2, slotW, slotH);
    const printed = pattern.pieces
      .find((p) => p.pieceKey === 'lead-facing')!
      .constructionMarks!.filter((m) => m.copy === 0 && m.label.startsWith('Cut only after sewing'))
      .map((m) => m.points);
    assert.deepEqual(printed, clips);
    assert.equal(clips.length, slotW === slotH ? 4 : 5);
    assert.ok(serviceMm >= 2 * Math.PI * bendMm && leadMm >= serviceMm + pathMm + slackMm);
    const order = pattern.techPack.assemblySteps.map((s) => s.title);
    assert.ok(order.indexOf('Sew both exit boxes') < order.indexOf('Clip and turn the cord openings'));
    assert.ok(order.indexOf('Install and remove the lead') > order.indexOf('Close and settle the lining'));
  }
});
test('walk each layer at its own seam radius and preserve the wipe opening when loft changes', () => {
  const first = draftSpec({ bays: baysDefault() }, 'tote');
  const added = draftSpec({ bays: { ...baysDefault(), insulationMm: 10 } }, 'tote');
  const original = carryLayout(first).bays!,
    revised = carryLayout(added).bays!;
  assert.equal(original.outer, 94);
  assert.equal(revised.outer, 104);
  assert.equal(revised.bore, 84);
  assert.equal(revised.dividerX - original.dividerX, 10);
  assert.equal(revised.wipeSlotW, original.wipeSlotW);
  const pattern = draftLocalPattern(added);
  assert.deepEqual(exportBlockers(pattern), []);
  const graph = pattern.constructionGraph!.sizes[0];
  for (const [part, d] of [
    ['lining', 84],
    ['core', 94],
    ['shell', 104],
  ] as const) {
    const wall = pattern.pieces.find((p) => p.pieceKey === 'bay-' + part)!;
    const end = pattern.pieces.find((p) => p.pieceKey === wall.pieceKey + '-end')!;
    const seam = graph.joins.find((j) => j.a.piece === wall.pieceKey && j.b.piece === end.pieceKey)!;
    assert.ok(Math.abs(wall.widthMm - d * Math.PI) < 0.01);
    assert.ok(Math.abs(measureRef(seam.b, end) - d * Math.PI) < 0.1);
    const span =
      Math.max(...end.seamAllowanceVerticesMm!.map((v) => v.x)) -
      Math.min(...end.seamAllowanceVerticesMm!.map((v) => v.x));
    assert.ok(Math.abs(span - d - (part === 'core' ? 0 : 20)) < 0.1);
  }
  assert.ok(
    pattern.techPack.materials.some((m) => m.item === 'Insulation fabric' && m.spec.includes('10 mm')),
  );
  const reopen = readProjectJson(JSON.stringify(pattern));
  assert.deepEqual(exportBlockers(reopen), []);
  assert.equal(reopen.draftSpec?.stitch?.bays?.insulationMm, 10);
});
test('removable modules combine without orphan cuts or loose 3D instances', () => {
  const spec = draftSpec({ route: routeDefault(), bays: baysDefault() });
  const p = draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(p), []);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))), []);
  for (const part of p.pieces.filter((piece) => /^(bank|lead|bay)-/.test(piece.pieceKey))) {
    const pose = carryAssembly(p, part, 0.001);
    assert.ok(pose, part.pieceKey);
    assert.equal(pose.instances.length, part.cutQty);
    assert.ok(Array.from(pose.geometry.getAttribute('position').array).every(Number.isFinite));
    pose.geometry.dispose();
    pose.seamLineGeometry.dispose();
  }
  const simple = draftLocalPattern(
    draftSpec({ bays: { ...baysDefault(), insulationMm: 0, divider: false } }, 'tote'),
  );
  assert.deepEqual(exportBlockers(simple), []);
  assert.ok(!simple.pieces.some((p) => /^bay-(core|rail|divider|wing)/.test(p.pieceKey)));
});
test('do not pass stale device data, removed fasteners, broken registration or impossible inserts', () => {
  const spec = draftSpec({ route: routeDefault(), bays: baysDefault() });
  const a = draftLocalPattern(spec);
  a.draftSpec!.stitch!.route!.plugWidthMm += 5;
  assert.ok(carryBlockers(a).length > 0);
  const b = draftLocalPattern(spec);
  b.techPack.notions = b.techPack.notions.filter((m) => m.item !== 'Divider fasteners');
  assert.ok(exportBlockers(b).some((m) => /fasteners/.test(m)));
  const c = draftLocalPattern(spec);
  c.pieces.find((p) => p.pieceKey === 'lining-front')!.constructionMarks = [];
  assert.ok(exportBlockers(c).length > 0);
  assert.throws(
    () => draftLocalPattern({ ...spec, scaleMm: { ...spec.scaleMm, depth: 100 } }),
    /bottle bay depth/i,
  );
  const huge = draftSpec({ route: { ...routeDefault(), bendMm: 100 } });
  assert.throws(() => draftLocalPattern(huge), /service bend/i);
  assert.throws(() => draftLocalPattern({ ...spec, features: [] }), /lining/);
});
test('editing a mobile project changes insert geometry while keeping the bag and the other mechanism', () => {
  const first = localDesign(
    'A backpack with a removable USB-C cable sleeve and an insulated bottle pocket',
    undefined,
    'mm',
  );
  const p = draftLocalPattern(first);
  const next = localDesign('Use thicker insulation', first, 'mm');
  const edited = draftLocalPattern(next);
  assert.deepEqual(exportBlockers(p), []);
  assert.deepEqual(exportBlockers(edited), []);
  assert.deepEqual(first.stitch?.route, next.stitch?.route);
  assert.deepEqual(first.scaleMm, next.scaleMm);
  assert.notEqual(
    p.pieces.find((p) => p.pieceKey === 'bay-shell')?.pathD,
    edited.pieces.find((p) => p.pieceKey === 'bay-shell')?.pathD,
  );
  const wider = localDesign('Widen the bottle bay by 30 mm', next, 'mm');
  assert.equal(wider.stitch?.bays?.dividerOffsetMm, 30);
  assert.equal(wider.stitch?.bays?.bottleDiameterMm, first.stitch?.bays?.bottleDiameterMm);
  assert.equal(wider.stitch?.bays?.insulationMm, next.stitch?.bays?.insulationMm);
  assert.deepEqual(wider.stitch?.route, first.stitch?.route);
  assert.deepEqual(exportBlockers(draftLocalPattern(wider)), []);
});

test('moving both divider rails keeps bottle size, anchors and clearance through export and reopening', () => {
  const both = (dividerOffsetMm: number) =>
    draftSpec({
      bays: { ...baysDefault(), dividerOffsetMm },
      route: { ...routeDefault(), side: 'left' },
    });
  const first = both(0),
    moved = both(30);
  const legacy = both(0);
  delete legacy.stitch!.bays!.dividerOffsetMm;
  assert.deepEqual(carryLayout(legacy), carryLayout(first));
  const a = carryLayout(first).bays!,
    { bays, route } = carryLayout(moved);
  assert.equal(bays!.centerX, a.centerX);
  assert.equal(bays!.outer, a.outer);
  assert.equal(bays!.dividerX, a.dividerX + 30);
  assert.equal(bays!.dryW, a.dryW - 30);
  assert.ok(route!.x - route!.bankW / 2 >= bays!.dividerX + bays!.railW + 10);
  assert.ok(bays!.wipeX >= bays!.dividerX + bays!.railW + 10);
  const before = draftLocalPattern(legacy),
    after = draftLocalPattern(moved);
  const stations = (p: typeof after, key: string) =>
    p.pieces
      .find((q) => q.pieceKey === key)!
      .constructionMarks!.filter((m) => m.label.startsWith('Divider station'))
      .map((m) => m.points[0].x);
  for (const key of ['lining-front', 'lining-back']) {
    const xs = stations(before, key);
    assert.equal(xs.length, 3);
    assert.deepEqual(
      stations(after, key),
      xs.map((x) => x + 30),
    );
  }
  const partX = (p: typeof after, key: string) => {
    const pose = carryAssembly(p, p.pieces.find((k) => k.pieceKey === key)!, 1)!;
    const x = pose.geometry.getAttribute('position').getX(0);
    pose.geometry.dispose();
    pose.seamLineGeometry.dispose();
    return x;
  };
  for (const key of ['bay-rail', 'bay-wing', 'bay-divider'])
    assert.equal(partX(after, key) - partX(before, key), 30);
  for (const key of ['bay-tab', 'bay-shell']) assert.equal(partX(after, key), partX(before, key));
  assert.match(
    after.techPack.assemblySteps.find((s) => s.title === 'Back the divider rails')!.sourceInstruction!,
    /30 mm extra/,
  );
  const reopened = readProjectJson(JSON.stringify(after));
  assert.equal(reopened.draftSpec!.stitch!.bays!.dividerOffsetMm, 30);
  assert.deepEqual(exportBlockers(reopened), []);
  before.draftSpec!.stitch!.bays!.dividerOffsetMm = 30;
  assert.ok(carryBlockers(before).length > 0);
});

test('repositioned rails cannot overrun either the wipe pocket or the battery cradle', () => {
  const offset = (dividerOffsetMm: number, divider = true) => ({
    ...baysDefault(),
    divider,
    dividerOffsetMm,
  });
  assert.throws(
    () => draftLocalPattern(draftSpec({ bays: offset(150) })),
    /shift the rails by at most 138 mm/,
  );
  assert.throws(
    () =>
      draftLocalPattern(draftSpec({ bays: offset(75), route: { ...routeDefault(), batteryWidthMm: 185 } })),
    /battery cradle/,
  );
  assert.deepEqual(
    carryLayout(draftSpec({ bays: offset(150, false) })),
    carryLayout(draftSpec({ bays: offset(0, false) })),
  );
  const narrow = draftLocalPattern(draftSpec({ bays: offset(138) }));
  assert.equal(narrow.pieces.find((p) => p.pieceKey === 'bay-wipes')!.widthMm, 120);
  assert.deepEqual(exportBlockers(narrow), []);
});
