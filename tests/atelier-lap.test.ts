import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {readProjectJson} from '../src/local/libraryFormat';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {ProgramFeature} from '../src/engineering/featureSchema';

function wrap(top:number,bottom:number,slant:number,lap=40,support=true,fastener:'button'|'snap'='snap'){
 const panel='base';
 const layers:ProgramFeature[]=support?[{kind:'interfacing',panel},{kind:'lining',panel}]:[];
 return draftLocalPattern(programSpec({
   title:'Fastened wrap',material:'cotton',color:'#A52D1D',width:Math.max(top,bottom),height:slant,depth:100,
   tool:{method:'program',panels:[{id:panel,form:'sector',size:[top,bottom,slant]}],
     finishes:[{edge:'base.all',how:'bind'}],
     features:[...layers,{kind:'wrapClosure',panel,fastener,hardwareMm:12,overlapMm:lap,count:4}]}
 },'mm','prompt'));
}
for(const [a,b,h] of [[260,260,220],[230,350,222],[490,360,360]])test('develop and refasten '+a+' and '+b+' mm banks with full support',()=>{
  const p=wrap(a,b,h,40,true,a>b?'button':'snap');
  const c=1-40/Math.min(a,b);
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(assemblyStatus(p).kind,'sewn');
  assert.equal(p.pieces.length,3);
  for(const piece of p.pieces){
    const view=buildAssemblyPiece(p,piece,1);
    const data=view.geometry.userData.closure;
    assert.ok(Math.abs(data.rimTopMm-a*c)<.001);
    assert.ok(Math.abs(data.rimBottomMm-b*c)<.001);
    assert.equal(data.settings,4);
    const m=view.geometry.getAttribute('position'),paper=view.geometry.getAttribute('stitchMm');
    const cols=m.count/17;
    let walked=0,developed=0;
    for(let i=1;i<cols;i++){
      walked+=Math.hypot(m.getX(i)-m.getX(i-1),m.getZ(i)-m.getZ(i-1));
      developed+=Math.hypot(paper.getX(i)-paper.getX(i-1),paper.getY(i)-paper.getY(i-1));
    }
    assert.ok(Math.abs(walked-a)<7);
    assert.ok(Math.abs(developed-a)<.1);
    view.geometry.dispose();view.seamLineGeometry.dispose();
  }
  assert.equal(p.draftSpec!.componentDesign!.motion?.length,4);
  assert.ok(p.techPack.notions.some(n=>n.item.includes(a>b?'buttons':'snaps')));
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
});
test('missing support, inadequate lap or infeasible spacing cannot produce a wrap',()=>{
  assert.throws(()=>wrap(280,280,210,32,false),/interfacing/);
  assert.throws(()=>wrap(290,380,280,22),/overlap/);
  assert.throws(()=>wrap(150,150,87),/closures/);
});

import {selectAssembled} from '../src/engineering/candidates';
import {lapDriver} from '../src/engineering/lapSurface';
test('a cheap layout cannot displace the next registered assembly and no valid alternative still holds',async()=>{
 const valid=wrap(280,305,192);
 const loose=draftLocalPattern(programSpec({
   title:'Unbound planar study',material:'cotton',color:'#A52D1D',width:280,height:192,depth:100,
   tool:{method:'program',panels:[{id:'outer',form:'rect',size:[280,192]}],
     finishes:[{edge:'outer.all',how:'finish'}],
     features:[{kind:'interfacing',panel:'outer'}]}
 },'mm','prompt'));
 const rows=[loose,valid].map((result,index)=>({row:{result,index}}));
 const notes:string[]=[],stop=new AbortController(),log=(reason:string)=>notes.push(reason);
 const choice=await selectAssembled(rows,stop.signal,log);
 assert.equal(choice.row.index,1);
 assert.equal(choice.assembly.kind,'sewn');
 assert.equal(notes.length,1);
 assert.equal((await selectAssembled(rows.slice(0,1),stop.signal,log)).assembly.kind,'technical');
 stop.abort();
 await assert.rejects(selectAssembled(rows,stop.signal,log),/abort/i);
});
test('the open lap keeps the paper map and geometry, closes back to the identical fasteners',()=>{
 const p=wrap(216,295,190);
 const view=buildAssemblyPiece(p,p.pieces[0],1);
 const clip=lapDriver(view.geometry)!;
 const coords=()=>Array.from(view.geometry.getAttribute('position').array);
 const uv=Array.from(view.geometry.getAttribute('stitchMm').array);
 const start=coords(), first=clip.buttons[0],mate=clip.buttons[1];
 const gap=(x:number)=>Math.hypot(...first.set(x).elements.slice(12,15).map((a,i)=>a-mate.set(x).elements[i+12]));
 assert.ok(gap(0)<3);assert.ok(gap(1)>50);
 clip.apply(1);
 assert.notDeepEqual(coords(),start);
 assert.deepEqual(Array.from(view.geometry.getAttribute('stitchMm').array),uv);
 clip.apply(0);
 assert.deepEqual(coords(),start);
 clip.buttons.forEach(b=>b.base.dispose());
 view.geometry.dispose();view.seamLineGeometry.dispose();
});

import {buildProgram} from '../src/engineering/workspace';
import {reviewPacket} from '../src/engineering/review';
import {fitLimits} from '../src/engineering/fitLimits';
test('a claim about a closed circumference cannot be supported by the flat lengths',()=>{
  const request='Wrist 16 cm, widest part 27, length 23.';
  const shape={title:'Fleece',material:'fleece',color:'#789012',width:306,height:230,depth:86} as const;
  const make=(form:'sector'|'lap',size:number[])=>buildProgram({...shape,tool:{
    method:'program',panels:[{id:'sheet',form,size}],finishes:[{edge:'sheet.all',how:'bind'}],
    features:[{kind:'interfacing',panel:'sheet'},{kind:'wrapClosure',panel:'sheet',count:3,hardwareMm:18,fastener:'snap',overlapMm:36}]
  }},{request,units:'in',source:'prompt'});
  assert.deepEqual(fitLimits(request,'in').map(v=>v.mm),[160,270]);
  assert.throws(()=>make('sector',[196,306,230]),/requires at least 270 mm/);
  const {spec}=make('lap',[160,270,230]);
  const p=draftLocalPattern(spec);
  const json=JSON.parse(reviewPacket(p,'Check this fit.'));
  const d=json.fastenedRims[0];
  assert.equal(d.closedTopMm,160);assert.equal(d.closedBottomMm,270);
  assert.equal(d.topLapMm,36);assert.equal(d.bottomLapMm,60.75);assert.equal(d.axialMm,230);
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(assemblyStatus(p).kind,'sewn');
});

import {programFeatureBlockers} from '../src/engineering/featureChecks';
test('a stale closed measurement fails again on saved issue review even after changing the fabric',()=>{
 const p=wrap(196,306,230,36);
 p.atelier={version:1,project:crypto.randomUUID(),source:'device',turns:[{by:'maker',text:'Top girth 160 mm, bottom girth 270 mm.'},
   {by:'maker',text:'Change to grey twill.'}],locks:{},observations:[],assumptions:[],repairs:[]};
 assert.match(programFeatureBlockers(p).join(),/requires at least 270 mm/);
 p.atelier.turns.push({by:'maker',text:'Top girth 150 mm, bottom girth 245 mm.'});
 assert.deepEqual(programFeatureBlockers(p),[]);
});
