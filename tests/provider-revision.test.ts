import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import type {Context} from '../src/ai/protocol';
import {planRevision, type RevisionPatch} from '../worker/revision';

function context(request:string): Context {
  const receipt=JSON.parse(readFileSync('docs/qa/studio-repair/cloud-revision-plan.json','utf8')).records[0];
  return {request,locks:{height:304.8},history:[],units:'mm',prior:{
    version:1,proposal:receipt.response.proposal,grounding:receipt.response.grounding,locks:{height:304.8},
  }};
}
const edit=(ctx:Context, operations:RevisionPatch['operations'])=>planRevision(ctx, async()=>({decision:'edit',operations,message:''}));

test('a model can revise eight individual arm patterns without rewriting the shell', async()=>{
  const ctx=context('Give every arm a slightly longer reach.');
  const before=structuredClone(ctx.prior!.proposal);
  const result=(await edit(ctx,[{field:'reach',index:-1,operation:'multiply',value:1.15}]))!.result;
  assert.equal(result.kind,'plan',JSON.stringify(result));
  if(result.kind!=='plan'||result.proposal.shape.kind!=='surface'||before.shape.kind!=='surface')throw Error('Expected a surface revision');
  assert.deepEqual(result.proposal.dimensions,before.dimensions);
  assert.deepEqual(result.proposal.shape.stations,before.shape.stations);
  assert.deepEqual(result.proposal.shape.embroidery,before.shape.embroidery);
  assert.equal(result.proposal.shape.limbs.length,8);
  const originalArms = before.shape.limbs;
  result.proposal.shape.limbs.forEach((arm,i)=>assert.deepEqual(arm,{...originalArms[i],reach:originalArms[i].reach*1.15}));
  assert.deepEqual(ctx.prior!.proposal,before);
});
test('no-op, out-of-range and unrelated envelope changes cannot generate successful revision messages',async()=>{
  const ctx=context('Lengthen the first arm a little.');
  for (const operation of [
    {field:'reach',index:0,operation:'multiply',value:1},
    {field:'reach',index:0,operation:'set',value:9000},
    {field:'width',index:-1,operation:'multiply',value:1.6},
    {field:'reach',index:11,operation:'multiply',value:1.15},
  ] as const) assert.equal((await edit(ctx,[operation]))!.result.kind,'question');
});

test('a hem-sweep patch changes bridal cutting lines but preserves the wearer, fitted girths and shoulder-to-hem length', async()=>{
  const {buildCloudSpec}=await import('../src/ai/compile');
  const {blocks}=await import('../src/ai/garmentPlan');
  const {distance3}=await import('../src/local/developable/panelStrip');
  const {draftLocalPattern}=await import('../src/local/construction');
  const {DOMParser,XMLSerializer,DOMImplementation}=await import('@xmldom/xmldom');
  Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
  const prior:NonNullable<Context['prior']>={version:1,grounding:{observations:[],uncertainties:[]},locks:{height:1390},
    garmentMeasurements:{...blocks.A,bust:968,waist:812,hip:1002},garmentMeasuredFields:['bust','waist','hip'],
    proposal:{version:1,name:'Bridal toile',material:'satin',color:'#f8f6f2',dimensions:{width:400,height:1390,depth:250},
      shape:{kind:'garment',style:'bridal-slip',block:'A',lengthMm:1390,bustEaseMm:50,waistEaseMm:30,hipEaseMm:55,hemSweepMm:1850}}};
  const ctx:Context={request:'Add 250 mm of hem sweep and keep my measurements.',prior,locks:prior.locks,units:'mm',history:[]};
  const result=(await edit(ctx,[{field:'hemSweepMm',index:-1,operation:'add',value:250}]))!.result;
  if(result.kind!=='plan')throw Error('Expected the edited gown: '+JSON.stringify(result));
  const original=buildCloudSpec(prior,'mm','prompt');
  const modified=buildCloudSpec({...prior,proposal:result.proposal},'mm','prompt');
  assert.deepEqual(modified.cloudDesign?.garmentMeasurements,prior.garmentMeasurements);
  assert.deepEqual(modified.cloudDesign?.garmentMeasuredFields,prior.garmentMeasuredFields);
  const neckline=(await edit({...ctx,request:'Lower the front neckline by 25 mm.'},
    [{field:'necklineDropMm',index:-1,operation:'add',value:25}]))!.result;
  if(neckline.kind!=='plan'||neckline.proposal.shape.kind!=='garment')throw Error('Expected edited neckline');
  assert.equal(neckline.proposal.shape.necklineDropMm,60);
  const front=buildCloudSpec({...prior,proposal:neckline.proposal},'mm','prompt',original);
  assert.deepEqual(front.cloudDesign?.garmentMeasurements,prior.garmentMeasurements);
  assert.equal(result.proposal.dimensions.height,1390);
  const cut=(spec:typeof modified)=>draftLocalPattern(spec).pieces.map(piece=>piece.pathD);
  assert.notDeepEqual(cut(modified),cut(original));
  function girth(spec:typeof modified, row:number) {
    return spec.componentDesign!.panels.filter(panel=>panel.id.startsWith('gore')).reduce((total,panel)=>{
      if(panel.form.kind!=='developed-strip')throw Error('Expected gown panel.');
      return total+distance3(...panel.form.rows[row]);
    },0);
  }
  assert.ok(Math.abs(girth(original,0)-1850)<1e-5);
  assert.ok(Math.abs(girth(modified,0)-2100)<1e-5);
  for(const [row,expected] of [[2,1057],[3,842],[5,1018]])
    assert.ok(Math.abs(girth(modified,row)-expected)<1e-5,'Fitted girth changed at row '+row);
  const invalid=(await edit(ctx,[{field:'lengthMm',index:-1,operation:'add',value:200}]))!.result;
  assert.equal(invalid.kind,'question','Locked 1390 mm length must still be enforced');
});
