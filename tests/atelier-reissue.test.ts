import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {conceptSchema,revisionSchema} from '../src/atelier/contract';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {refreshGuide} from '../src/engineering/reissue';
import {buildRecord} from '../src/engineering/project';
Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
function saved(legacy=true){
  const c=conceptSchema.parse({title:'Curved swatch',width:300,height:210,depth:20,material:'canvas',color:'#345678',
    tool:{method:'program',panels:[{id:'panel',form:'rect',size:[300,210]}],finishes:[{edge:'panel.all',how:'bind'}]}});
  const p=draftLocalPattern(programSpec(c,'mm','prompt'));
  const meta=p.atelier=revisionSchema.parse({version:1,turns:[],locks:{width:300},observations:[],source:'openai',current:c,
    assumptions:[],repairs:[],project:crypto.randomUUID()});
  if(legacy){
    const data=p.draftSpec!.componentDesign!.drafting!.resources;
    data.expandedBytes=(data.expandedBytes??200)-1;
    p.techPack.notions[0].spec='Earlier purchasing instructions';
  }
  p.work={version:1,pieces:[],checked:[],inspected:[],cursor:'op-oeu6v0-1'};
  meta.record=buildRecord(p,meta,crypto.randomUUID(),'Swatch','issued','sewn',[]);
  return readProjectJson(JSON.stringify(p));
}
test('a changed guide can be reissued from intact cuts without writing over the original',async()=>{
  const p=saved(),before=JSON.stringify(p);
  assert.ok(exportBlockers(p).length);
  const updated=await refreshGuide(p,async s=>draftLocalPattern(s));
  assert.ok(updated);
  assert.equal(JSON.stringify(p),before);
  assert.notEqual(updated.id,p.id);
  assert.equal(updated.atelier?.parent,p.id);
  assert.equal(updated.atelier?.record?.parentIssue,p.atelier?.record?.issue);
  assert.notEqual(updated.atelier?.record?.issue,p.atelier?.record?.issue);
  assert.deepEqual(updated.work,p.work);
  assert.equal(updated.pieces[0].pathD,p.pieces[0].pathD);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(updated))),[]);
});
test('a current, tampered, working or unconfirmed file cannot enter a reissue',async()=>{
  const p=saved(false),draft=async()=>{throw Error('Must not be called')};
  let count=0;
  const checked=async()=>{count++;return draft()};
  assert.equal(await refreshGuide(p,checked),undefined);
  const q=saved();
  q.pieces[0].pathD+=' L10,10';
  assert.equal(await refreshGuide(q,checked),undefined);
  const r=saved();
  r.atelier!.record!.state='working';
  assert.equal(await refreshGuide(r,checked),undefined);
  const s=saved();
  delete s.atelier!.record!.paper;
  assert.equal(await refreshGuide(s,checked),undefined);
  assert.equal(count,0);
});
test('a repair must preserve physical pieces, material, operations and seam partners',async()=>{
  for(const field of ['cut','material','seam','step']){
    const p=saved();
    assert.equal(await refreshGuide(p,async s=>{
      const q=draftLocalPattern(s);
      if(field==='cut')q.pieces[0].cutQty++;
      if(field==='material')q.pieces[0].materialSpec='wool';
      if(field==='seam')q.constructionGraph!.sizes[0].finishes.pop();
      if(field==='step')q.techPack.assemblySteps.pop();
      return q;
    }),undefined);
  }
});
