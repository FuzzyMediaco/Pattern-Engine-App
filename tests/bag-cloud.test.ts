import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation} from '@xmldom/xmldom';
import {buildCloudSpec} from '../src/ai/compile';
import type {SavedDesign} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {measureRef} from '../src/local/graphBuilder';
import {exportBlockers} from '../src/utils/exportReadiness';
import {planRevision} from '../worker/revision';

Object.assign(globalThis,{document:{implementation:new DOMImplementation()}});
const design:SavedDesign={version:1,locks:{width:250},grounding:{observations:[],uncertainties:[]},
  proposal:{version:1,name:'Lined camera accessory pouch',dimensions:{width:250,height:160,depth:75},
    material:'canvas',color:'#76503d',shape:{kind:'bag',style:'pouch',closure:'zipper',lining:true,pocket:true,wristLoop:true}}};

test('the measured bag plan compiles to boxed shell and lining with a real zipper, opening and pocket',async()=>{
  const draft=draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
  assert.deepEqual(exportBlockers(draft),[]);
  assert.ok(['bag-front','bag-back','lining-front','lining-back','strap','patch-pocket'].every(key=>draft.pieces.some(p=>p.pieceKey===key)));
  assert.ok(draft.techPack.notions.some(n=>n.item==='Zipper' && n.quantity.includes('325')));
  const graph=draft.constructionGraph!.sizes[0];
  const base=graph.joins.find(j=>j.id.includes('Base')) ?? graph.joins.find(j=>j.id.toLowerCase().includes('bottom'));
  assert.ok(base);
  assert.ok(measureRef(base.a,draft.pieces.find(p=>p.pieceKey===base.a.piece)!)>30);
  const edit=await planRevision({request:'Remove the exterior pocket',locks:design.locks,prior:design,units:'mm',history:[]},
    async()=>({decision:'edit',message:'The pocket has been removed.',operations:[{field:'bagPocket',index:-1,operation:'set',value:0}]}));
  assert.equal(edit?.result.kind,'plan');
  if(edit?.result.kind!=='plan')throw Error('Expected a bag revision');
  const changed=draftLocalPattern(buildCloudSpec({...design,proposal:edit.result.proposal},'mm','prompt'));
  assert.deepEqual(exportBlockers(changed),[]);
  assert.ok(!changed.pieces.some(piece=>piece.pieceKey==='patch-pocket'));
  assert.equal(changed.draftSpec!.scaleMm.width,250);
  const impossible=structuredClone(design);
  impossible.proposal.dimensions.depth=140;
  assert.throws(()=>buildCloudSpec(impossible,'mm','prompt'),/lower corners/);
});
