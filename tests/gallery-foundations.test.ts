import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { catalogPlanSchema, catalogCloudSpec } from '../src/ai/catalogPlan';
import { savedDesignSchema } from '../src/ai/protocol';
import { draftLocalPattern } from '../src/local/construction';
import { exportBlockers } from '../src/utils/exportReadiness';
import { blazerAssembly, blazerStitches } from '../src/utils/blazerAssembly';
import { sewingEvidence } from '../src/ai/sewingEvidence';

Object.assign(globalThis, {DOMParser, XMLSerializer, document: {implementation:new DOMImplementation()}});
function spec(selection: unknown) {
  const shape = catalogPlanSchema.parse({kind:'catalog',selection});
  const saved = savedDesignSchema.parse({
    version:1, locks:{}, grounding:{observations:[],uncertainties:[]},
    proposal:{version:1,name:'Foundation test',material:'cotton',color:'#58627a',dimensions:{width:400,height:550,depth:120},shape},
  });
  return catalogCloudSpec(saved,'mm','prompt');
}

test('catalog options reach the physical shark pieces and retain the turning gap', () => {
  const small = draftLocalPattern(spec({foundation:'hi',scalePercent:70}));
  const large = draftLocalPattern(spec({foundation:'hi',scalePercent:90}));
  assert.deepEqual(exportBlockers(small), []);
  assert.deepEqual(exportBlockers(large), []);
  const bodyWidth = (draft:typeof large) => {
    const xs = draft.pieces.find(p=>p.name==='Body')!.verticesMm.map(p=>p.x);
    return Math.max(...xs)-Math.min(...xs);
  };
  assert.ok(Math.abs(bodyWidth(large)/bodyWidth(small)-90/70)<.005);
  assert.ok(large.constructionGraph!.sizes[0].openings.length > 0);
});

test('the blazer uses its named reference body, and changing ease changes cutting contours', () => {
  const request = {foundation:'jaeger',referenceBlock:'A',buttons:'2',chestEasePercent:8,
    waistEasePercent:14,hipsEasePercent:12,lengthBonusPercent:19};
  const first = spec(request);
  assert.equal(first.measurements?.chest,900);
  assert.equal(first.baseSize,'Reference A');
  const before = draftLocalPattern(first);
  const after = draftLocalPattern(spec({...request,chestEasePercent:10}));
  assert.deepEqual(exportBlockers(before), []);
  assert.deepEqual(exportBlockers(after), []);
  assert.notEqual(before.pieces.find(p=>p.name==='Front')!.pathD,after.pieces.find(p=>p.name==='Front')!.pathD);
  assert.throws(()=>catalogCloudSpec({...first.cloudDesign!,locks:{height:550}},'mm','prompt'),/exact finished dimensions/);
});

test('the blazer closes its curved centre back and registers hardware and the doubled welt to the print', () => {
  const shape={foundation:'jaeger',referenceBlock:'A',buttons:'2',chestEasePercent:8,
    waistEasePercent:15,hipsEasePercent:12,lengthBonusPercent:15};
  const draft=draftLocalPattern(spec(shape));
  const piece=(name:string)=>draft.pieces.find(p=>p.name===name)!;
  const seams=draft.constructionGraph!.sizes[0].joins;
  const evidence=sewingEvidence(draft)!;
  const closure=evidence.closures?.find(c=>c.kind==='buttons');
  assert.ok(closure && closure.kind==='buttons');
  // Independently read from the two transformed uses on the real A-block cutting sheet.
  assert.deepEqual(closure.printedCentersMm,[[38.5,369.65],[38.5,478.44]]);
  assert.equal(closure.count,2);
  const hardware=blazerStitches(draft,piece('Front'),1)!;
  const rings=hardware.filter(g=>g.userData.threadColor==='#a08b75');
  assert.equal(rings.length,2);
  const center=rings.map(ring=>{
    const a=ring.getAttribute('position');
    return [0,1].map(axis=>Array.from({length:a.count-1},(_,i)=>axis?a.getY(i):a.getX(i)).reduce((total,v)=>total+v,0)/(a.count-1));
  });
  for (const [x] of center) assert.ok(Math.abs(x)<.1,'buttons meet at center front');
  assert.ok(Math.abs(center[0][1]-center[1][1]-108.79)<.7);
  assert.deepEqual(evidence.pockets?.map(p=>p.construction),['single welt','double welt','lined patch','lined patch']);
  const welt=piece('Chest Pocket Welt'), mesh=blazerAssembly(draft,welt,1)!;
  const boundary=mesh.seamLineGeometry.getAttribute('position');
  const xyz=(i:number)=>[boundary.getX(i),boundary.getY(i),boundary.getZ(i)];
  for(const [i,j] of [[0,2],[3,5]]) {
    assert.ok(Math.hypot(...xyz(i).map((v,k)=>v-xyz(j)[k]))<.2,'welt lips meet at the registered seam after folding');
  }
  assert.ok(xyz(1)[1]-xyz(0)[1]>13,'the folded edge rises approximately half the printed cutting width');
  const centerBack=seams.find(s=>s.id==='shell centre-back seam above vent')!.a;
  assert.ok(centerBack.kind==='rim');
  const back=blazerAssembly(draft,piece('Back'),1)!.seamLineGeometry.getAttribute('position');
  for(let i=Math.ceil(centerBack.start);i<=Math.floor(centerBack.end);i++)
    assert.ok(Math.abs(back.getX(i))<.01,'the two physical copies coincide along the curved seam');
  const seam=seams.find(s=>s.id==='Felt to shell, left front neck')!;
  const pointAt=(side:'a'|'b',end:'start'|'end',view:'relaxed'|'construction')=>{
    const ref=seam[side];assert.ok(ref.kind==='rim');
    const host=draft.pieces.find(p=>p.pieceKey===ref.piece)!;
    const mesh=blazerAssembly(draft,host,1,view)!,pos=mesh.seamLineGeometry.getAttribute('position');
    const idx=ref[end],i=Math.floor(idx)%host.verticesMm.length,j=(i+1)%host.verticesMm.length,t=idx-Math.floor(idx);
    const xyz=[pos.getX(i)*(1-t)+pos.getX(j)*t,pos.getY(i)*(1-t)+pos.getY(j)*t,pos.getZ(i)*(1-t)+pos.getZ(j)*t];
    mesh.geometry.dispose();mesh.seamLineGeometry.dispose();return xyz;
  };
  for(const end of ['start','end'] as const) {
    const gap=(view:'relaxed'|'construction')=>{
      const a=pointAt('a',end,view),b=pointAt('b',end==='start'?'end':'start',view);
      return Math.hypot(...a.map((v,i)=>v-b[i]));
    };
    assert.ok(gap('relaxed')<2,'the walked felt seam lands at the worn shell neckline');
    assert.ok(gap('construction')>35,'the original exploded-inspection collar pose stays independently available');
  }
});
