import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { compileProgram, programInstructions, programTool, type ProgramTool } from '../src/engineering/program';
import { programSpec } from '../src/engineering/workspace';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { exportBlockers } from '../src/utils/exportReadiness';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { componentAssembly } from '../src/utils/componentAssembly';
import { pieceColor } from '../src/utils/assemblyPreview';
import { measureRef } from '../src/local/graphBuilder';

Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });
const dims = { width: 330, height: 250, depth: 178 };
const gusset = programTool.parse(JSON.parse(programInstructions.split('\n')[1]));
type Body = Omit<ProgramTool, 'method'>;
const designs = {
  padded: {
    panels: [{ id: 'body', form: 'rect', size: ['width', 'height'], copies: 2 }],
    joins: [{ a: 'body.1.all', b: 'body.2.all', gap: 80 }],
    fill: true,
  },
  tube: {
    panels: [
      { id: 'wall', form: 'tube', size: ['width', 'depth', 'height'] },
      { id: 'base', form: 'disc', size: ['depth'] },
    ],
    joins: [
      { a: 'wall.seamStart', b: 'wall.seamEnd' },
      { a: 'wall.small', b: 'base.all' },
    ],
    finishes: [{ edge: 'wall.large', how: 'bind' }],
  },
  shell: {
    panels: [{ id: 'wedge', form: 'gore', size: ['width', 'height'], copies: 6 }],
    joins: [{ a: 'wedge.*.right', b: 'wedge.next.left', gap: 90 }],
    fill: true,
  },
  facing: {
    panels: [
      { id: 'top', form: 'rect', size: ['width', 'height', 20] },
      { id: 'lining', form: 'rect', size: ['width', 'height', 20], material: 'Lining' },
      { id: 'wall', form: 'band', size: ['depth'], profile: 'top' },
    ],
    joins: [
      { a: 'lining.all', b: 'top.all', kind: 'overlay' },
      { a: 'top.all', b: 'wall.near' },
      { a: 'wall.seamStart', b: 'wall.seamEnd' },
    ],
    finishes: [{ edge: 'wall.far', how: 'hem', allowance: 20 }],
    pocket: { wall: 'wall', width: 120, height: 86, top: 32 },
  },
  slot: {
    panels: [
      { id: 'left', form: 'rect', size: ['width/2', 'height'] },
      { id: 'right', form: 'rect', size: ['width/2', 'height'] },
    ],
    joins: [{ a: 'left.right', b: 'right.left', opening: 52, at: 0.35 }],
    finishes: [
      ...['left.top', 'left.bottom:left', 'right.top:bottom'].map((edge) => ({
        edge,
        how: 'hem' as const,
        allowance: 15,
      })),
    ],
  },
  zip: {
    panels: [{ id: 'body', form: 'rect', size: ['width', 'height'], copies: 2 }],
    joins: [
      { a: 'body.1.top', b: 'body.2.top', zip: 'width' },
      { a: 'body.1.right:left', b: 'body.2.right:left', orientation: 'same' },
    ],
  },
  seam: {
    panels: [
      {
        id: 'cap',
        form: 'path',
        points: [
          [0, 0],
          ['width', 0],
          ['width', 'height'],
          ['width/2', 'height+50', 0, 'height'],
        ],
      },
      { id: 'ruffle', form: 'rect', size: ['walk(cap.e3)*2', 'depth'] },
    ],
    joins: [{ a: 'ruffle.top', b: 'cap.e3', kind: 'gather', ratio: 2 }],
    finishes: [
      { edge: 'ruffle.right:left', how: 'hem' },
      { edge: 'cap.e4', how: 'hem' },
      { edge: 'cap.e1:e2', how: 'hem' },
    ],
  },
  strip: {
    panels: [
      {
        id: 'panel',
        form: 'strip',
        points: [
          [0, 0, 0, 'width', 0, 0],
          [0, 'height', 0, 'width', 'height', 'depth/4'],
        ],
      },
    ],
    finishes: [{ edge: 'panel.all', how: 'bind' }],
  },
  gusset,
  custom: {
    ...gusset,
    panels: [
      {
        id: 'face',
        form: 'path',
        points: [
          [0, 0],
          ['width', 0],
          ['width*1.1', 'height*.7', 'width*.75', 'height'],
          [0, 'height'],
          ['width*.1', 'height*.8', 'width*.1', 'height*.2', 0, 0],
        ],
        copies: 2,
        mirror: true,
      },
      gusset.panels[1],
    ],
  },
} satisfies Record<string, Body>;

function compile(input: Body, dimensions = dims) {
  return compileProgram({ ...input, method: 'program' }, dimensions, 10);
}

function make(input: Body, dimensions = dims) {
  const spec = programSpec(
    {
      ...dimensions,
      tool: { ...input, method: 'program' },
      title: 'Custom study',
      material: 'cotton',
      color: '#142e37',
    },
    'mm',
    'prompt',
    10,
  );
  const draft = draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(draft), []);
  return draft;
}

test('model example is reproducible and all program fixtures draft, save, reopen and export measured vectors', () => {
  const print = { multiSize: false, showSeamAllowance: true };
  for (const [name, input] of Object.entries(designs)) {
    const draft = make(input);
    const saved = readProjectJson(JSON.stringify(draft));
    assert.deepEqual(exportBlockers(saved), [], name);
    assert.equal(saved.pieces.length, draft.pieces.length, name);
    const svg = buildStandaloneSvg(saved, print);
    assert.match(svg, /width="100" height="100"/);
    for (const piece of saved.pieces)
      assert.ok(svg.includes(piece.seamAllowancePathD), name + ' ' + piece.pieceKey);
    assert.equal(buildStandaloneSvg(draft, print), svg, name);
    assert.equal(draft.validation.passed, true, name);
  }
});

test('a measured wall follows the changing ellipse, with the gap registered on one rail only', () => {
  for (const width of [220, 330, 470]) {
    const pattern = make({ ...gusset, contrastColor: '#ed0833' }, { ...dims, width });
    const [face, wall] = pattern.pieces;
    assert.equal(face.cutQty, 2);
    assert.equal(pieceColor(wall, pattern), '#ed0833');
    assert.equal(pieceColor(face, pattern), '#142e37');
    const a = width / 2,
      b = dims.height / 2,
      h = ((a - b) / (a + b)) ** 2;
    const perimeter = Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
    assert.ok(Math.abs(wall.widthMm - perimeter) < 0.2);
    const graph = pattern.constructionGraph!.sizes[0];
    assert.equal(graph.openings.length, 1);
    const gap = graph.openings[0].refs[0];
    assert.ok(
      Math.abs(
        measureRef(
          gap,
          pattern.pieces.find((p) => p.pieceKey === gap.piece)!,
        ) - 80,
      ) < 0.01,
    );
    const side = componentAssembly(pattern, wall, 0.01)!;
    const skins = componentAssembly(pattern, face, 0.01)!;
    assert.equal(skins.instances.length, 2);
    assert.equal('mirrorZ' in skins.instances[1] && skins.instances[1].mirrorZ, true);
    const rim = side.geometry.getAttribute('position');
    const seam = skins.seamLineGeometry.getAttribute('position');
    // The opposite walk direction must align every edge sample, including closure.
    assert.equal(rim.count, 2 * seam.count);
    for (let i = 0; i < seam.count; i++) {
      const j = seam.count - 1 - i;
      assert.ok(Math.abs(rim.getX(2 * i) - seam.getX(j)) < 1e-5);
      assert.ok(Math.abs(rim.getY(2 * i) - seam.getY(j)) < 1e-5);
      assert.ok(Math.abs(rim.getZ(2 * i) - seam.getZ(j)) < 1e-5);
      assert.ok(Math.abs(rim.getZ(2 * i + 1) + seam.getZ(j)) < 1e-5);
    }
  }
});

test('native arcs, cubics and profile measurement expressions change the actual pieces', () => {
  const variable: Body = {
    lets: { r: 'min(width,height)/2', tab: 'hypot(3,4) + 2*sa', circumference: 'walk(arc.e1)' },
    panels: [
      {
        id: 'arc',
        form: 'path',
        points: [
          [0, 0],
          ['r', 0, 'pi', '2*r', 0],
        ],
      },
      { id: 'trim', form: 'rect', size: ['circumference', 'tab'] },
    ],
    joins: [{ a: 'arc.e1', b: 'trim.top' }],
    finishes: [
      { edge: 'arc.e2', how: 'bind' },
      { edge: 'trim.right:left', how: 'bind' },
    ],
  };
  for (const height of [130, 250]) {
    const draft = make(variable, { ...dims, height });
    const trim = draft.pieces[1];
    assert.ok(Math.abs(trim.widthMm - (height / 2) * Math.PI) < 0.05);
    assert.equal(trim.heightMm, 25);
  }
  const draft = make(designs.custom);
  assert.ok(draft.pieces[0].geometry?.edges.some((e) => e.kind === 'cubic'));
  assert.notDeepEqual(draft.pieces[0].verticesMm, make(gusset).pieces[0].verticesMm);
  assert.notEqual(draft.pieces[1].widthMm, make(gusset).pieces[1].widthMm);
  const skin = componentAssembly(draft, draft.pieces[0], 0.01)!;
  assert.equal(skin.instances.length, 2);
});

test('repeated joins close each adjacent copy and a single marked gap, with no duplicate shells', () => {
  for (const copies of [4, 6, 9]) {
    const { panels, ...graph } = designs.shell;
    const pattern = make({ ...graph, panels: [{ ...panels[0], copies }] });
    const { joins } = pattern.draftSpec!.componentDesign!;
    assert.equal(joins.length, copies);
    assert.equal(joins.filter((j) => j.turningGapMm).length, 1);
    assert.equal(componentAssembly(pattern, pattern.pieces[0], 0.01)!.instances.length, copies);
    assert.deepEqual(
      joins.map((j) => [j.a.copy, j.b.copy]),
      Array.from({ length: copies }, (_, i) => [i, (i + 1) % copies]),
    );
  }
});

test('spatial development retains the original diagonal, wall layers and patch attachments use registered placements', () => {
  const strip = make(designs.strip);
  const model = componentAssembly(strip, strip.pieces[0], 1)!;
  const v = model.geometry.getAttribute('position');
  assert.equal(v.count, 4);
  assert.ok(
    Math.abs(
      Math.hypot(v.getX(2) - v.getX(1), v.getY(2) - v.getY(1), v.getZ(2) - v.getZ(1)) -
        Math.hypot(dims.width, dims.height),
    ) < 0.001,
  );
  assert.equal(model.geometry.index?.count, 6);
  const facing = make(designs.facing);
  for (const piece of facing.pieces) assert.ok(componentAssembly(facing, piece, 0.01), piece.pieceKey);
  assert.ok(
    facing.pieces.find((p) => p.pieceKey === 'patch-pocket')?.constructionMarks?.some((m) => m.kind === 'opening'),
  );
  assert.ok(
    facing.pieces.find((p) => p.pieceKey === 'wall')?.constructionMarks?.some((m) => m.kind === 'placement'),
  );
});

test('permanent access, zipper and gather are distinct measured operations', () => {
  const slot = make(designs.slot),
    zip = make(designs.zip),
    gather = make(designs.seam);
  const joins = slot.draftSpec!.componentDesign!.joins;
  assert.deepEqual(
    joins.map((j) => [j.a.window?.part, j.b.window?.part]),
    [
      ['before', 'after'],
      ['after', 'before'],
    ],
  );
  assert.ok(joins.every((j) => j.b.window?.center === 0.65 && j.a.window?.spanMm === 52));
  assert.ok(slot.pieces.every((p) => p.constructionMarks?.some((m) => m.kind === 'placement')));
  assert.ok(slot.techPack.assemblySteps.some((s) => /52 mm slot/.test(s.instruction)));
  assert.ok(zip.techPack.notions.some((n) => n.item === 'Invisible zipper'));
  assert.equal(zip.draftSpec!.componentDesign!.joins[0].zipperMm, dims.width);
  assert.equal(gather.draftSpec!.componentDesign!.joins[0].ratio, 2);
  assert.ok(gather.pieces[1].widthMm > 2 * dims.width);
});

test('reject executable syntax, inherited identifiers, hidden payloads, cycles and excessive work', () => {
  for (const attack of [
    'eval(1)',
    'Math.sin(pi)',
    'process.env',
    'new Function()',
    '1/0',
    '1/(1-1)',
    'sqrt(-1)',
    'width+height) * 2',
    'walk(missing.edge)',
    '1e15',
    '9*99999*99999',
    '-'.repeat(40) + 'pi',
  ]) {
    assert.throws(() => compile({ ...gusset, lets: { bad: attack } }), attack);
  }
  assert.throws(() => compile({ ...gusset, lets: { width: 123 } }), /redefine/);
  assert.throws(() => compile({ ...gusset, lets: { a: 'b', b: 'a' } }), /circular/);
  assert.throws(() => compile({ ...gusset, lets: { constructor: 'pi' } }));
  assert.throws(() => programTool.parse({ ...gusset, code: 'anything' }));
  assert.throws(() => compile({ ...gusset, panels: [{ ...gusset.panels[0], id: '__proto__' }] }));
  assert.throws(
    () =>
      compile({
        ...gusset,
        panels: Array.from({ length: 5 }, (_, i) => ({
          id: 'piece' + i,
          form: 'rect',
          size: [90, 80],
          copies: 16,
        })),
      }),
    /64/,
  );
});

test('reject unaccounted, reused and disconnected edges and invalid mechanics before drafting', () => {
  assert.throws(() => compile({ ...designs.padded, joins: [] }), /Join or finish/);
  assert.throws(() => compile({ ...designs.padded, finishes: [{ edge: 'body.2.top', how: 'hem' }] }), /used twice/);
  assert.throws(
    () => compile({ ...designs.padded, fill: false, joins: [], finishes: [{ edge: 'body.*.all', how: 'hem' }] }),
    /detached/,
  );
  assert.throws(() => compile({ ...designs.padded, joins: [{ a: 'body.1.all', b: 'body.2.all' }] }), /turning gap/);
  assert.throws(
    () => compile({ ...designs.padded, joins: [{ a: 'body.1.all', b: 'body.2.all', gap: 330 }] }),
    /turning gap/,
  );
  assert.throws(
    () => compile({ ...designs.slot, joins: [{ a: 'left.right', b: 'right.left', opening: 240 }] }),
    /slot/,
  );
  assert.throws(() => compile({ ...designs.slot, joins: [{ a: 'left.right', b: 'right.top' }] }), /measures/);
  assert.throws(
    () => compile({ ...designs.slot, joins: [{ a: 'left.right', b: 'right.left', zip: 310 }] }),
    /zipper/,
  );
  assert.throws(() => compile({ ...designs.facing, pocket: { ...designs.facing.pocket, width: 600 } }), /clear/);
  assert.throws(
    () =>
      compile({
        panels: [
          {
            id: 'a',
            form: 'path',
            points: [
              [0, 0],
              [180, 130],
              [0, 140],
              [200, 0],
            ],
          },
        ],
      }),
    /cross/,
  );
  assert.throws(
    () =>
      compile({
        panels: [
          {
            id: 'a',
            form: 'strip',
            points: [
              [0, 0, 0],
              [50, 100, 20],
            ],
          },
        ],
      }),
    /XYZ/,
  );
});

test('flat registered panels align through access breaks and around rotated joins', () => {
  const pattern = make(designs.slot);
  const mesh = pattern.pieces.map((p) => componentAssembly(pattern, p, 1)!);
  const points = mesh.map((g) => g.geometry.getAttribute('position'));
  const at = (i: number, v: number) => [points[i].getX(v), points[i].getY(v)];
  assert.deepEqual(at(0, 1), at(1, 0));
  assert.deepEqual(at(0, 2), at(1, 3));
  assert.deepEqual(at(0, 0), [-dims.width / 2, dims.height / 2]);
  const turned = make({
    panels: [
      { id: 'arm', form: 'rect', size: ['width/2', 'height'] },
      { id: 'tab', form: 'rect', size: ['height', 'depth'] },
    ],
    joins: [{ a: 'tab.bottom', b: 'arm.right' }],
    finishes: [
      { edge: 'arm.top', how: 'bind' },
      { edge: 'arm.bottom:left', how: 'hem' },
      { edge: 'tab.top:right', how: 'hem' },
      { edge: 'tab.left', how: 'bind' },
    ],
  });
  const [arm, tab] = turned.pieces.map((p) => componentAssembly(turned, p, 1)!.geometry.getAttribute('position'));
  assert.equal(tab.getX(3), arm.getX(1));
  assert.equal(tab.getY(3), arm.getY(1));
  assert.equal(tab.getX(2), arm.getX(2));
  assert.equal(tab.getY(2), arm.getY(2));
});

test('a congruent backing is basted before closing its host even when the order supplied was reversed', () => {
  const pattern = make({ ...designs.facing, joins: [...designs.facing.joins].reverse() });
  assert.equal(pattern.draftSpec!.componentDesign!.joins[0].overlay, true);
  const skewed: Body = {
    panels: [
      { id: 'face', form: 'rect', size: [100, 100] },
      {
        id: 'skew',
        form: 'path',
        points: [
          [0, 0],
          [100, 0],
          [160, 80],
          [60, 80],
        ],
      },
    ],
    joins: [{ a: 'skew.all', b: 'face.all', kind: 'overlay' }],
    finishes: [{ edge: 'face.all', how: 'bind' }],
  };
  // Four equal 100 mm sides do not make a rhombus fit a square.
  assert.throws(() => compile(skewed), /backing/);
});
