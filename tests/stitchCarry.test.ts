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
import { missingConstruction } from '../src/atelier/evidence';
import { inventory } from '../src/stitch/assurance';
import { Box3 } from 'three';
import { studies } from '../src/stitch/spatial';
import { spatialModel } from '../src/stitch/spatialModel';
import { toggleInsert, insertRequest } from '../src/stitch/carryChoice';
import { extraPocket, mechanismGap } from '../src/stitch/requirements';
import { routeDefault, baysDefault, resolvePlan, carrySummary } from '../src/stitch/actions';
import { emptyPlan, type StitchPlan } from '../src/stitch/plan';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
// The original schema saved both sleeve and wipe pocket implicitly.
function legacyBays() {
  return {
    dividerOffsetMm: 0,
    bottleDiameterMm: 76,
    bottleHeightMm: 215,
    insulationMm: 5,
    gripMm: 4,
    divider: true,
  };
}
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
  const first = draftSpec({ bays: legacyBays() }, 'tote');
  const added = draftSpec({ bays: { ...legacyBays(), insulationMm: 10 } }, 'tote');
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
  assert.ok(pattern.techPack.materials.some((m) => m.item === 'Insulation fabric' && m.spec.includes('10 mm')));
  const reopen = readProjectJson(JSON.stringify(pattern));
  assert.deepEqual(exportBlockers(reopen), []);
  assert.equal(reopen.draftSpec?.stitch?.bays?.insulationMm, 10);
});
test('removable modules combine without orphan cuts or loose 3D instances', () => {
  const spec = draftSpec({ route: routeDefault(), bays: legacyBays() });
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
  const spec = draftSpec({ route: routeDefault(), bays: legacyBays() });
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
      bays: { ...legacyBays(), dividerOffsetMm },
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
    const pose = carryAssembly(
      p,
      p.pieces.find((k) => k.pieceKey === key)!,
      1,
    )!;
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
    ...legacyBays(),
    divider,
    dividerOffsetMm,
  });
  assert.throws(() => draftLocalPattern(draftSpec({ bays: offset(150) })), /shift the rails by at most 138 mm/);
  assert.throws(
    () => draftLocalPattern(draftSpec({ bays: offset(75), route: { ...routeDefault(), batteryWidthMm: 185 } })),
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

test('all seven insert combinations cut and teach only the selected modules', () => {
  for (let bits = 1; bits < 8; bits++) {
    const bottle = !!(bits & 1),
      wipes = !!(bits & 2),
      divider = !!(bits & 4);
    const spec = draftSpec({ route: routeDefault(), bays: { ...baysDefault(), bottle, wipes, divider } });
    const p = draftLocalPattern(spec);
    assert.deepEqual(exportBlockers(p), []);
    assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))), []);
    const study = studies(p).find((s) => s.kind === 'bays')!;
    assert.ok(study);
    const operations = p.techPack.assemblySteps.map((s) => s.sourceInstruction).join(' ');
    for (const [active, cut, label, guide] of [
      [bottle, /^bay-(?:shell|rim|core|lining|tab)/, 'Bottle', /\bbottle\b/i],
      [wipes, /^bay-wipe/, 'Refill', /\bwipe\b/i],
      [divider, /^bay-(?:rail|divider|wing)/, 'Divider', /\bdivider\b/i],
    ] as const) {
      assert.equal(
        p.pieces.some((piece) => cut.test(piece.pieceKey)),
        active,
        cut.source,
      );
      assert.equal(
        study.parts.some((part) => part.name === label),
        active,
        label,
      );
      assert.equal(guide.test(operations), active, guide.source);
    }
    const m = spatialModel(spec, study);
    for (const [i, part] of study.parts.entries()) {
      if (!['Refill', 'Bottle', 'Divider'].includes(part.name)) continue;
      const bounds = () => m.groups.map((g) => new Box3().setFromObject(g).max.y);
      m.pose(0, 0);
      const before = bounds();
      m.pose(1, 2, i);
      const after = bounds();
      assert.equal(study.lift!(i).name, part.name);
      assert.ok(after[i] > before[i]);
      assert.ok(
        after.every((hi, j) => i === j || hi === before[j]),
        'unselected inserts stay seated',
      );
    }
    for (const group of m.groups) {
      const box = new Box3().setFromObject(group);
      assert.ok([...box.min.toArray(), ...box.max.toArray()].every(Number.isFinite));
    }
    m.dispose();
  }
});

test('a sleeve never silently includes a divider or a refill, even with over-eager planner actions', () => {
  const s = localDesign('A tote with an insulated bottle sleeve', undefined, 'mm');
  assert.equal(carrySummary(s.stitch!), 'an insulated bottle sleeve');
  assert.deepEqual(mechanismGap(s, 'a wipes pocket and movable divider')?.missing, [
    'a refill pocket and dispensing window',
    'a fitted divider and its attachments',
  ]);
  const plan = resolvePlan('bag', 'Give me just an insulated bottle pocket', 'mm', undefined, [
    { op: 'divider', mm: null },
    { op: 'wipes', mm: null },
    { op: 'bottle-bay', mm: null },
  ]);
  assert.deepEqual(plan.bays, baysDefault());
  assert.deepEqual(insertRequest('Wipe-clean tote, no divider or wipes, but keep the bottle sleeve'), {
    divider: false,
    wipes: false,
    bottle: true,
  });
  assert.equal(insertRequest('A wipe clean fabric').wipes, undefined);
  assert.deepEqual(insertRequest('Replace the bottle sleeve with a wipes pocket'), {
    bottle: false,
    wipes: true,
    divider: undefined,
  });
  assert.equal(toggleInsert(s.stitch!.bays, 'bottle', false), null);
  const moved = resolvePlan('bag', 'Move the divider 1 1/2 inches to the right', 'in', plan);
  assert.equal(moved.bays!.dividerOffsetMm, 38.1);
});

test('editing the refill changes cuts and clearance without changing carrier or electrical routing', () => {
  const first = localDesign(
    'A wired backpack with a USB-C cable sleeve and an insulated bottle pocket',
    undefined,
    'mm',
  );
  const second = localDesign('Remove the bottle sleeve and add a wipes pocket', first, 'mm');
  const revised = localDesign('Wipe width 150 mm, wipe depth 20 mm, wipe height 100 mm', second, 'mm');
  const p = draftLocalPattern(revised);
  assert.deepEqual(exportBlockers(p), []);
  assert.deepEqual(revised.scaleMm, first.scaleMm);
  assert.deepEqual(revised.stitch!.route, first.stitch!.route);
  assert.equal(revised.stitch!.bays!.bottle, false);
  const cut = p.pieces.find((q) => q.pieceKey === 'bay-wipes')!;
  assert.equal(cut.widthMm, 198);
  assert.equal(cut.heightMm, 128);
  assert.notEqual(cut.pathD, draftLocalPattern(second).pieces.find((q) => q.pieceKey === 'bay-wipes')!.pathD);
  const withWall = localDesign('Keep the wipes and add a removable divider', revised, 'mm');
  const wallOnly = localDesign('Remove the wipes and keep the divider', withWall, 'mm');
  assert.deepEqual(exportBlockers(draftLocalPattern(wallOnly)), []);
  assert.equal(wallOnly.stitch!.bays?.divider, true);
  assert.equal(wallOnly.stitch!.bays?.wipes, false);
  const last = localDesign('Remove the divider', wallOnly, 'mm');
  assert.equal(last.stitch!.bays, null);
  assert.deepEqual(last.stitch!.route, first.stitch!.route);
  p.draftSpec!.stitch!.bays!.wipeWidthMm = 180;
  assert.ok(carryBlockers(p).length > 0);
});

test('insert clearances are checked for the installed modules only', () => {
  const slim = draftSpec({ bays: toggleInsert(null, 'wipes', true) });
  slim.scaleMm.depth = 65;
  assert.deepEqual(exportBlockers(draftLocalPattern(slim)), []);
  const wall = structuredClone(slim);
  wall.stitch!.bays = toggleInsert(null, 'divider', true);
  assert.throws(() => draftLocalPattern(wall), /turning gap/);
  const tight = structuredClone(slim);
  tight.scaleMm.width = 140;
  assert.throws(() => draftLocalPattern(tight), /wipe refill/);
  const both = structuredClone(slim);
  both.stitch!.route = routeDefault();
  assert.throws(() => draftLocalPattern(both), /service bend/);
});

test('a refill tuple belongs to the loaded pack even before its noun', () => {
  for (const request of ['150 x 90 x 12 mm wipes pack', 'wipe refill measuring 15 × 9 × 1.2 cm']) {
    assert.equal(extraPocket('A lined tote with a pocket for a ' + request), false);
    assert.equal(extraPocket('A pocket for a ' + request + ' and a front patch pocket'), true);
    const spec = localDesign(
      'A lined tote with a pocket for a ' + request + ', bag size 430 x 360 x 180 mm',
      undefined,
      'mm',
    );
    const bay = carryLayout(spec).bays!;
    assert.deepEqual(spec.scaleMm, { width: 430, height: 360, depth: 180 });
    assert.deepEqual([bay.packW, bay.packH, bay.packD], [150, 90, 12]);
    assert.deepEqual(exportBlockers(draftLocalPattern(spec)), []);
  }
});

test('recorded bulky refill requests get measured U seams and preserve the pack across a divider edit', () => {
  const brief =
    'Create a lined commuter tote with a dedicated removable wipes pack pocket. No insulation, bottle compartment or cable. Use a medium sample size.';
  const revise =
    'Add a separate adjustable divider without removing the wipes pocket or adding a bottle sleeve.';
  for (const [w, h, d] of [
    [177.8, 101.6, 38.1],
    [120, 180, 35],
    [160, 100, 35],
    [150, 140, 80],
  ]) {
    const spec = localDesign(brief, undefined, 'in');
    assert.equal(spec.stitch!.bays!.wipeDepthMm, 35);
    spec.scaleMm = { width: 360, height: 300, depth: 150 };
    spec.stitch = resolvePlan('bag', brief, 'in', undefined, [
      { op: 'wipes', mm: null },
      { op: 'wipeWidth', mm: w },
      { op: 'wipeHeight', mm: h },
      { op: 'wipeDepth', mm: d },
    ]);
    assert.deepEqual(inventory(spec.stitch), ['wipe-pocket', 'wipe-gusset']);
    assert.equal(missingConstruction(spec, brief), undefined);
    const initial = draftLocalPattern(spec);
    assert.deepEqual(exportBlockers(initial), []);
    spec.stitch = resolvePlan('bag', revise, 'in', spec.stitch, [
      { op: 'divider', mm: null },
      { op: 'wipeDepth', mm: 8 },
    ]);
    assert.equal(missingConstruction(spec, revise), undefined);
    assert.deepEqual(inventory(spec.stitch), ['divider', 'wipe-pocket', 'wipe-gusset']);
    const p = draftLocalPattern(spec);
    assert.deepEqual(exportBlockers(p), []);
    assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))), []);
    const gusset = p.pieces.find((q) => q.pieceKey === 'bay-wipe-gusset')!;
    assert.equal(gusset.widthMm, d + 8);
    assert.ok(Math.abs(gusset.heightMm - (w + 12 + 2 * (h + 10))) < 0.01);
    const openings = p.constructionGraph!.sizes[0].openings;
    assert.ok(openings.some((item) => item.label === 'Refill depth clearance' && item.minimumMm === d));
    const seams = p.constructionGraph!.sizes[0].joins.filter((j) =>
      [j.a.piece, j.b.piece].includes(gusset.pieceKey),
    );
    assert.equal(seams.length, 2);
    for (const seam of seams) {
      for (const r of [seam.a, seam.b])
        assert.ok(
          Math.abs(
            measureRef(
              r,
              p.pieces.find((q) => q.pieceKey === r.piece)!,
            ) - gusset.heightMm,
          ) < 0.05,
        );
    }
    assert.ok(p.techPack.assemblySteps.find((s) => s.title === 'Form the refill gusset'));
    const pose = carryAssembly(p, gusset, 1)!;
    assert.ok(pose.geometry.getAttribute('position').array.every(Number.isFinite));
    pose.geometry.dispose();
    pose.seamLineGeometry.dispose();
    const study = studies(p).find((s) => s.kind === 'bays')!;
    const index = study.parts.findIndex((part) => part.name === 'Gusset');
    assert.ok(index >= 0);
    const model = spatialModel(spec, study);
    model.pose(1, 2, index);
    const bounds = new Box3().setFromObject(model.groups[index]);
    assert.ok(Math.abs(bounds.max.z - bounds.min.z - d - 8) < 0.01);
    model.dispose();
    p.pieces = p.pieces.filter((q) => q.pieceKey !== gusset.pieceKey);
    assert.ok(carryBlockers(p).length > 0);
    assert.deepEqual(studies(p), []);
  }
});

test('a thick refill needs length, width and full loaded depth, without reducing any requested dimension', () => {
  assert.throws(
    () => localDesign('A lined tote with a 160 x 90 x 85 mm wipes pack', undefined, 'mm'),
    /up to 80 mm/,
  );
  const spec = localDesign('A tote with a 160 x 90 x 45 mm wipes pack', undefined, 'mm');
  spec.scaleMm.depth = 68;
  assert.throws(() => draftLocalPattern(spec), /thickness and finger access/);
  spec.scaleMm.depth = 120;
  spec.scaleMm.height = 175;
  assert.throws(() => draftLocalPattern(spec), /below the bag closure/);
  spec.scaleMm.height = 360;
  spec.stitch!.route = routeDefault();
  assert.throws(() => draftLocalPattern(spec), /service bend/);
});

test('insert synonyms match the actual dispensing feature without consuming another pocket', () => {
  const carrier = localDesign('A lined tote with a dedicated removable wipes pack pocket', undefined, 'mm');
  for (const term of [
    'dedicated removable wipes pack pocket',
    'top-loading, faced dispensing pocket',
    'wet-wipe dispenser pocket',
    'sealed wipes-pack pocket',
    'top-loading pocket for a removable pack of wipes',
    'pocket with a faced dispensing window',
    'pocket sized for a sealed 160 × 100 × 35 mm wipes pack',
  ]) {
    assert.equal(extraPocket(term), false, term);
    assert.equal(missingConstruction(carrier, term), undefined, term);
    for (const other of ['a separate front pocket', 'two outside pockets', 'an interior patch pocket']) {
      const message = 'A ' + term + ' and ' + other;
      assert.equal(extraPocket(message), true, message);
      assert.deepEqual(missingConstruction(carrier, message)?.missing, ['pocket pieces'], message);
    }
  }
  const plain = localDesign('A lined tote with a bottle sleeve', undefined, 'mm');
  assert.ok(
    missingConstruction(plain, 'a faced dispensing pocket')?.missing.includes(
      'a refill pocket and dispensing window',
    ),
  );
});
