import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {turnKey} from '../src/engineering/checkpoint';
import {rankCandidates,optionFor} from '../src/engineering/candidates';
import {buildRecord,projectProblems,inspectDraft} from '../src/engineering/project';
import {applyProgramPatch,modelCall} from '../src/engineering/patches';
import {atelierPrompt} from '../worker/atelier';
import {providerSchema} from '../worker/providerSchema';
import {blankTurnSchema,conceptSchema,revisionSchema} from '../src/atelier/contract';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import {silhouette} from '../src/engineering/reference';
Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const raw={method:'program',panels:[{id:'face',form:'ellipse',size:['width','height'],copies:2}],joins:[{a:'face.1.all',b:'face.2.all',gap:80}],fill:true};
const c=conceptSchema.parse({title:'Padded study',width:330,height:220,depth:40,material:'canvas',color:'#223344',tool:raw});
const draft=()=>draftLocalPattern(programSpec(c,'mm','prompt'));

test('Alternate panel networks compete by actual cuts. Recoloring earns no slot',()=>{
  const one=draft(),two=structuredClone(one);
  two.title='Renamed';two.primaryColor='#445566';
  assert.equal(rankCandidates([{index:1,result:one},{index:2,result:two}],'beginner',[]).length,1);
  assert.throws(()=>optionFor(c,JSON.stringify({...raw,fill:false})),/filling/);
  assert.throws(()=>optionFor({...c,tool:{...raw,features:[{kind:'lining'}]} as typeof c.tool},JSON.stringify(raw)),/lining/);
  const seams=inspectDraft(one).seams;
  assert.equal(seams.length,one.constructionGraph!.sizes[0].joins.length);
  assert(seams.length>0&&seams.every(row=>Number(row[3])>0&&Number(row[4])>0));
});
test('An atomic patch honors locks, never mutates the source and cannot address prototype properties',()=>{
  const call=modelCall.parse({op:'set',group:'dimension',id:'height',value:'260'});
  assert.throws(()=>applyProgramPatch({source:c,locks:{height:220},calls:[call]}),/confirmed/);
  assert.equal(applyProgramPatch({source:c,locks:{},calls:[call]}).height,260);
  assert.equal(c.height,220);
  for(const id of ['constructor','__proto__','toString','a.b','1/2','prototype']){
    assert(!modelCall.safeParse({...call,group:'lets',id}).success);
  }
  assert.throws(()=>applyProgramPatch({source:c,locks:{},calls:[call,{...call,group:'panels',id:'z'}]}));
  assert.equal(c.height,220);
});
test('Independent blank authoring cannot call catalog tools or inspect solved examples',()=>{
  for(const provider of ['anthropic','openai'] as const){
    const {wire}=providerSchema(blankTurnSchema,provider);
    const {system}=atelierPrompt({version:1,engineering:1,brief:'A shaped object',blind:true,locks:{},observations:[],history:[],units:'mm',current:c},false,0,provider);
    assert.doesNotMatch(JSON.stringify(wire)+system,/measured-skirt|teagan|tote|side strip:|Example for curved faces/);
  }
});
test('Each request step replays on reconnect with a distinct user-scoped billing key',async()=>{
  const id=crypto.randomUUID();
  assert.equal(await turnKey(id,1),await turnKey(id,1));
  assert.notEqual(await turnKey(id,1),await turnKey(id,2));
  assert.notEqual(await turnKey(id,1),await turnKey(crypto.randomUUID(),1));
});
test('Project evidence survives reopen, catches tampering and prevents working drafts from being issued',()=>{
  const p=draft();
  const meta=p.atelier=revisionSchema.parse({version:1,turns:[],locks:{height:220},observations:[],source:'openai',current:c,
    assumptions:[],repairs:[],project:crypto.randomUUID()});
  assert.deepEqual(projectProblems(p),[]);
  meta.record=buildRecord(p,meta,crypto.randomUUID(),'Study','issued','sewn',[]);
  assert.deepEqual(exportBlockers(p),[]);
  const reopened=readProjectJson(JSON.stringify(p));
  assert.deepEqual(projectProblems(reopened),[]);
  meta.record.measurements[0].target++;
  assert.ok(projectProblems(p).length);
  meta.record.measurements[0].target--;
  meta.record.state='working';
  assert.ok(exportBlockers(p).length);
  meta.record.state='issued';
  meta.check={verdict:'revise',note:'Wrong shape',correction:'Correct it'};
  assert.ok(exportBlockers(p).length);
});
test('Contour sampling distinguishes a cropped foreground from a wider version and ignores a blank image',()=>{
  const pixels=new Uint8ClampedArray(64*64*4).fill(255);
  assert.equal(silhouette(pixels,64,64),undefined);
  const add=(w:number)=>{for(let y=10;y<54;y++)for(let x=10;x<10+w;x++)pixels[(y*64+x)*4]=0;return silhouette(pixels,64,64)!};
  const a=add(20),b=add(36);
  assert(b.aspect>a.aspect*1.6);
});

import {localDesign} from '../src/atelier/localDesign';
import {inspectionText} from '../src/engineering/project';
test('A reviewer sees both segments of a closure that continues below the waistband',()=>{
  const p=draftLocalPattern(localDesign('maxi skirt'));
  const d=JSON.parse(inspectionText(p,'gore'));
  assert.equal(d.selected,'gore');
  assert.equal(d.openings[0].totalMm,220);
  assert.deepEqual(d.openings[0].segmentsMm,[35,185]);
  assert(d.openings[1].totalMm>d.openings[1].minimumMm);
  assert.equal(d.finishedMm.find((r:string[])=>r[0]==='Waist to finished hem')[1],p.draftSpec!.scaleMm.height);
});

import {comparisonReport,crossSections,reviewPacket} from '../src/engineering/review';
test('Proposed profile is compared with accepted geometry once, and review sees all hardware',()=>{
  const contour=(dip:number)=>[{x:0,y:0},{x:120,y:dip},{x:240,y:0},{x:240,y:140},{x:0,y:140}];
  assert.equal(crossSections(contour(32))?.upper[3],32);
  assert.equal(crossSections(contour(64))?.upper[3],64);
  const shape=(dip:number)=>draftLocalPattern(programSpec(conceptSchema.parse({...c,width:240,height:140,tool:{
    ...raw,panels:[{id:'face',form:'path',points:contour(dip).map(v=>[v.x,v.y]),copies:2}]
  }}),'mm','prompt'));
  const p=shape(32),q=shape(64);
  const change=comparisonReport(q,p)!.profilesAtEighthsMm[0];
  assert.equal(change.accepted?.upper[3],32);
  assert.equal(change.proposed?.upper[3],64);
  const suit=draftLocalPattern(localDesign('three-piece suit'));
  const packet=JSON.parse(reviewPacket(suit,'A fitted sample'));
  assert.deepEqual(packet.notions,suit.techPack.notions.map(n=>[n.item,n.quantity]));
  assert(packet.notions.some((n:string[])=>n[0].includes('Trousers')&&n[0].includes('Buttons')));
});

import {itemEvidence} from '../src/engineering/project';
import {checkRetention} from '../src/engineering/retention';
import {unnamedStudy} from './fixtures/unnamedStudy';

test('Physical item references follow connected copies and tabs survive unrelated revisions',()=>{
  const suit=draftLocalPattern(localDesign('three-piece suit'));
  const {items}=itemEvidence(suit);
  assert.equal(items.length,3);
  assert.equal(new Set(items.flatMap(i=>i.copies)).size,suit.pieces.reduce((n,p)=>n+p.cutQty,0));
  const shape=unnamedStudy();
  const a=draftLocalPattern(programSpec(shape,'mm','prompt'));
  const evidence=itemEvidence(a);
  assert.equal(evidence.items.length,1);
  assert.ok(evidence.checks.some(m=>m.kind==='zip'&&m.toMm>140));
  const b=draftLocalPattern(programSpec({...shape,operations:[]},'mm','prompt'));
  assert.throws(()=>checkRetention(a,b,'Remove the pocket'),/Preserve lining/);
  assert.throws(()=>checkRetention(a,b,'Change the depth'),/Preserve lining/);
  assert.doesNotThrow(()=>checkRetention(a,b,'Remove the lining'));
});

import {replayMethod} from '../worker/workshop';
test('Reusable programs must replay on changed dimensions, with equivalent interfaces',()=>{
  assert.equal(replayMethod(c,'mm'),true);
  const fixed=conceptSchema.parse({...c,tool:{...raw,panels:[{...raw.panels[0],size:[330,220]}]}});
  assert.equal(replayMethod(fixed,'mm'),false);
});

import {orderState} from '../src/atelier/revisionChecks';
test('An authorized follow-up sketch can refine the selected project and preserve fit',()=>{
  const prior=draft();
  prior.atelier=revisionSchema.parse({version:1,turns:[],locks:{height:220},observations:['A central dip'],source:'openai',current:c,
    assumptions:[],repairs:[],project:crypto.randomUUID()});
  const entry={text:'Keep my measurements and follow this new contour',photos:[],shareTrace:true,
    sketch:[[0,0],[1,0],[1,1],[0,1]] as [number,number][]};
  const order={entry,prior,turns:[],units:'mm' as const,provider:'openai' as const};
  const turn=orderState(order);
  assert.equal(turn.prior,prior);
  assert.equal(turn.state.locks.height,220);
  assert.deepEqual(turn.state.observations,['A central dip']);
  assert.equal(orderState({...order,entry:{...entry,text:'New project with this contour'}}).prior,undefined);
  assert.equal(orderState({...order,entry:{...entry,shareTrace:false}}).prior,undefined);
});
