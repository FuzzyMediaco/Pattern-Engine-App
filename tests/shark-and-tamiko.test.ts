import assert from 'node:assert/strict';
import test from 'node:test';
import { draftLocalPattern } from '../src/local/construction';
import { hasCrossingBoundary } from '../src/local/offsetBoundaries';
import { exportBlockers } from '../src/utils/exportReadiness';
import type { ConfirmedDraftSpec } from '../src/types/pattern';

const request: ConfirmedDraftSpec = {
  constructionId: 'hi',
  objectName: 'Shark soft toy',
  subSilhouette: 'Shark',
  category: 'Plush',
  primaryColor: 'Blue',
  unitSystem: 'mm',
  baseSize: 'Custom',
  scaleMm: { width: 400, height: 550 },
  targetDimensionsSummary: '75% of the Hi design',
  seamAllowanceMm: 10,
  fabricType: 'Cotton fleece',
  closures: [],
  features: [],
  gradingStyle: 'single-size',
  sourceType: 'prompt',
  proficiencyLevel: 4,
  additionalNotes: '',
  options: { size: 75, fabricWidthMm: 1500 },
};

test('shark develops mating fins, cuttable tooth bases and separate four-colour fabric requirements', () => {
  const b = draftLocalPattern(request),
    sg = b.constructionGraph!.sizes[0];
  assert.deepEqual(b.validation.blockers, []);
  assert.equal(b.pieces.length, 9);
  assert.equal(b.techPack.materials.length, 4);
  assert.ok(b.techPack.materials.some((m) => m.spec === 'Non-fraying felt'));
  assert.equal(sg.joins.filter((j) => j.id.startsWith('Pectoral fin outline')).length, 2);
  assert.equal(sg.joins.filter((j) => j.id.endsWith('Teeth attachment')).length, 2);
  assert.equal(sg.openings[0].label, 'Under-tail turning opening');
});

test('an enlarged fin keeps its stitched contour and a single non-crossing cut allowance', () => {
  const b = draftLocalPattern({
    ...request,
    seamAllowanceMm: 10.1,
    options: { size: 113.8, fabricWidthMm: 1513.3 },
  });
  const fin = b.pieces.find((p) => p.name === 'Top Of Fin')!;
  assert.equal(hasCrossingBoundary(fin.verticesMm), false);
  assert.equal(hasCrossingBoundary(fin.seamAllowanceVerticesMm!), false);
  assert.notEqual(fin.seamAllowancePathD, fin.pathD);
  assert.deepEqual(exportBlockers(b), []);
});

test('the zero-waste top uses a continuous folded piece, three internal seams and adequate head clearance', () => {
  const spec = {
    ...request,
    constructionId: 'tamiko',
    objectName: 'Zero-waste top',
    category: 'Top',
    fabricType: 'Linen plain weave',
    options: { fabricWidthMm: 1500 },
    measurements: {
      chest: 1100,
      head: 595,
      hpsToWaistBack: 465,
      waistToHips: 205,
      shoulderSlope: 15,
      shoulderToShoulder: 465,
    },
  };
  const b = draftLocalPattern(spec);
  assert.deepEqual(b.validation.blockers, []);
  const p = b.pieces[0],
    sg = b.constructionGraph!.sizes[0];
  assert.equal(p.cutOnFold, true);
  assert.equal(sg.joins.length, 3);
  assert.ok(sg.joins.every((j) => j.a.kind === 'line' && j.b.kind === 'line' && j.a.copy !== j.b.copy));
  assert.ok(sg.openings.some((o) => o.minimumMm === 620));
  assert.match(p.sewingNotes, /crosswise fabric fold/i);
  const stripe = draftLocalPattern({ ...spec, fabricType: 'Linen directional stripe' });
  assert.ok(stripe.validation.blockers?.some((b) => b.includes('Material fits usable width')));
});

test('shark schematic poses the physical cuts and registers the fin, tail and closed nose dart', async () => {
  const {catalogAssembly} = await import('../src/utils/catalogAssembly');
  const draft = draftLocalPattern(request);
  const graph = draft.constructionGraph!.sizes[0];
  const cuts = draft.pieces.map(p=>p.pathD);
  const panels = new Map(draft.pieces.map(piece => [piece.pieceKey, catalogAssembly(draft,piece,1)!]));
  let physical = 0;
  for (const piece of draft.pieces) {
    const panel = panels.get(piece.pieceKey)!;
    assert.equal(panel.instances.length,piece.cutQty,piece.name);
    physical += panel.instances.length;
    assert.ok([...panel.geometry.getAttribute('position').array].every(Number.isFinite),piece.name);
    assert.ok(panel.seamLineGeometry.getAttribute('position').count>20,piece.name);
    if (piece.cutQty===2) assert.equal(panel.instances[1].mirrorZ,true);
  }
  assert.equal(physical,14);

  function ends(ref:typeof graph.joins[number]['a']) {
    assert.equal(ref.kind,'rim');
    const piece = draft.pieces.find(p=>p.pieceKey===ref.piece)!;
    const points = piece.verticesMm.length;
    const indices = new Set<number>();
    for (const j of graph.joins) {
      for (const r of [j.a,j.b]) if(r.kind==='rim' && r.piece===ref.piece) {
        indices.add(r.start%points);
        indices.add(r.end%points);
      }
    }
    for (let i=0;i<points;i+=Math.max(1,Math.floor(points/160))) indices.add(i);
    const order=[...indices].sort((a,b)=>a-b);
    const contour = panels.get(piece.pieceKey)!.seamLineGeometry.getAttribute('position');
    return [ref.start,ref.end].map(i=>{
      const index=order.indexOf(i%points);
      return [contour.getX(index),contour.getY(index),contour.getZ(index)];
    });
  }

  for (const id of ['Tail root 1','Upper fin root 1','Jaw to body 1','Nose dart 1']) {
    const join=graph.joins.find(j=>j.id===id)!;
    const a=ends(join.a),b=ends(join.b).reverse();
    for(let i=0;i<2;i++) {
      const separation=Math.hypot(...a[i].map((n,k)=>n-b[i][k]));
      assert.ok(separation<2, `${id} endpoint mismatch by ${separation.toFixed(2)} mm`);
    }
  }
  const registered=(id:string,side:'a'|'b')=>{
    const ref=graph.joins.find(j=>j.id===id)![side];
    return ends(ref).map(([x,y,z])=>[x,y,ref.copy===1 ? -z : z]);
  };
  const distance=(p:number[],q:number[])=>Math.hypot(...p.map((v,k)=>v-q[k]));
  for(const name of ['Front belly dart','Rear belly dart','Front jaw centre','Upper lip 1','Lower lip 1','Upper lip 2','Lower lip 2','Upper Teeth attachment','Lower Teeth attachment']){
    const a=registered(name,'a'),b=registered(name,'b');
    for(const endpoint of a) assert.ok(Math.min(...b.map(p=>distance(p,endpoint)))<2,
      name+' must end on its actual mating half.');
  }
  for(const side of ['1','2']){
    const upper=registered('Upper lip '+side,'a').sort((a,b)=>Math.abs(a[2])-Math.abs(b[2]));
    const lower=registered('Lower lip '+side,'a').sort((a,b)=>Math.abs(a[2])-Math.abs(b[2]));
    assert.ok(Math.abs(upper[0][2])<.1 && Math.abs(lower[0][2])<.1);
    assert.ok(distance(upper[1],lower[1])<2,'Both lips meet at one mouth corner.');
    assert.ok(upper[0][1]>lower[0][1]+10,'The middle of the mouth has a visible lining opening.');
    assert.ok(upper[0][1]<Math.max(...registered('Front jaw centre','a').map(p=>p[1]))-10,
      'The jaw hangs below the snout seam.');
  }
  assert.deepEqual(draft.pieces.map(p=>p.pathD),cuts);
  const missingSeam = structuredClone(draft);
  missingSeam.constructionGraph!.sizes[0].joins = [];
  assert.equal(catalogAssembly(missingSeam,missingSeam.pieces[0],1),undefined);
  for (const panel of panels.values()) {
    panel.geometry.dispose();
    panel.seamLineGeometry.dispose();
  }
});
