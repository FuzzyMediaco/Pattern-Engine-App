import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {Adjust} from '../src/atelier/Adjust';
import {bomberControls,bomberEdit} from '../src/atelier/bomberEditor';
import {readLocks} from '../src/ai/client';
import {localDesign} from '../src/atelier/localDesign';
import {conceptOf,construct} from '../src/atelier/construct';
import {assertRevision} from '../src/atelier/revisionChecks';
import {draftLocalPattern} from '../src/local/construction';
import {bomberIds as ids} from '../src/local/developable/bomber';
import {distance,pt,sampleGeometry,type Point} from '../src/local/developable/geometry';
import {locateRef,measureRef,rim,traceRef} from '../src/local/graphBuilder';
import {readProjectJson} from '../src/local/libraryFormat';
import {bomberAssembly,bomberTopstitch} from '../src/utils/bomberAssembly';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {PatternPiece,UniversalPatternBundle as Pattern} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const brief='A denim bomber jacket with corduroy collar and silk lining. 50% stretch rib, 24 in separating zipper. Chest 48 in, chest ease 7 in, waist 40 in. Hem sweep 52 in.';
const inset='Set the collar back ⅜ inch from center front.';
const bands='Add 2 inch canvas end tabs and waistband stretch 20%.';
const shape='Use asymmetric sleeve caps, front cap ease 13 mm, back cap ease 2 mm, pitch marks 72 mm from the underarm.';
const piece=(p:Pattern,k:string)=>p.pieces.find(pc=>pc.pieceKey===k)!;
const graph=(p:Pattern)=>p.constructionGraph!.sizes[0];
const near=(a:number,b:number,tol=.025)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b);
const reopen=(p:Pattern)=>readProjectJson(JSON.stringify(p));
function draft(request=brief,prior?:Pattern){
  const p=draftLocalPattern(localDesign(request,prior?.draftSpec));
  assert.deepEqual(exportBlockers(p),[]);
  if(prior)assertRevision(prior,p,request);
  return p;
}
function edge(p:PatternPiece,name:string,copy=0){
  const run=sampleGeometry(p.geometry!).ranges.get(name)!;
  return rim(p.pieceKey,copy,run.start,run.end);
}
const length=(p:PatternPiece,name:string)=>measureRef(edge(p,name),p);
const ink=(p:PatternPiece,label:string,copy:number)=>p.constructionMarks!.find(m=>m.label===label&&m.copy===copy)!.points[0];
function cutWalk(pc:PatternPiece,path:Point[]){
  // Project both seam stations onto the issued outer cut. Walk that
  // polygon independently, including fractional first and last edges.
  const cut=pc.seamAllowanceVerticesMm!;
  const station=(q:Point,before:Point,after:Point)=>{
    const d=distance(before,after),normal=pt((after.y-before.y)/d,(before.x-after.x)/d);
    const cross=(a:Point,b:Point)=>a.x*b.y-a.y*b.x;
    let best=Infinity,s=0,walk=0;
    for(const [i,a] of cut.entries()){
      const b=cut[(i+1)%cut.length],len=distance(a,b);
      if(!len)continue;
      const segment=pt(b.x-a.x,b.y-a.y),offset=pt(a.x-q.x,a.y-q.y);
      const t=cross(offset,normal)/cross(normal,segment);
      const gap=cross(offset,segment)/cross(normal,segment);
      if(t>=0&&t<=1&&gap>0&&gap<best){s=walk+t*len;best=gap;}
      walk+=len;
    }
    assert.ok(best>0&&best<30);
    return {s,walk};
  };
  const a=station(path[0],path[0],path[1]),b=station(path.at(-1)!,path.at(-2)!,path.at(-1)!),span=Math.abs(a.s-b.s);
  return Math.min(span,a.walk-span);
}

test('the front and facing retain each designed collar stop on both seam and cut walks',()=>{
  const a=draft(),p=reopen(draft(inset,a));
  assert.deepEqual(exportBlockers(p),[]);
  const front=piece(p,ids.front),facing=piece(p,ids.facing);
  const cut=[front,facing].map(pc=>{
    const lead=edge(pc,'neckLead'),path=traceRef(lead,pc);
    near(measureRef(lead,pc),9.525);
    for(const n of [0,1])near(distance(ink(pc,'Collar stop',n),path.at(-1)!),0);
    return cutWalk(pc,path);
  });
  near(cut[0],cut[1],.08);
  assert.ok(cut[0]>8&&cut[0]<9.5);
  for(const i of [0,1]){
    near(length(piece(a,ids.collar),'shell-front'+i)-length(piece(p,ids.collar),'shell-front'+i),9.525);
    near(length(piece(a,ids.undercollar),'lining-facing'+i)-length(piece(p,ids.undercollar),'lining-facing'+i),9.525);
  }
  for(const side of ['Right','Left']){
    near(length(piece(a,ids.collar),'shell-back'+side),length(piece(p,ids.collar),'shell-back'+side));
    near(length(piece(a,ids.back),'neck'+side),length(piece(p,ids.back),'neck'+side));
  }
  near(length(piece(a,ids.front),'zipper'),length(front,'zipper'));
  const leads=graph(p).joins.filter(j=>j.step==='Close the collar setbacks');
  assert.equal(leads.length,2);
  assert.ok(leads.every(j=>j.mechanics==='match'&&j.orientation==='same'&&j.registerEnds));
  const revised=draft('Increase the collar setback by 5 mm',p);
  near(length(piece(revised,ids.front),'neckLead'),14.525);
  const flush=draft('Remove the collar setback',revised);
  assert.equal(piece(flush,ids.collar).pathD,piece(a,ids.collar).pathD);
});

test('independent front and back cap ease registers a real crown, then flat lower seams on all four sleeves',()=>{
  const a=draft(),p=reopen(draft(shape,a));
  const g=graph(p),joins=g.joins.filter(j=>j.step.startsWith('Set in'));
  assert.equal(joins.length,16);
  assert.equal(joins.filter(j=>j.mechanics==='ease').length,8);
  for(const j of joins){
    const body=piece(p,j.a.piece),sleeve=piece(p,j.b.piece);
    const host=measureRef(j.a,body),cap=measureRef(j.b,sleeve);
    const front=[ids.front,ids.liningFront].some(key=>key===body.pieceKey);
    assert.ok(j.registerEnds);
    const ends=traceRef(j.b,sleeve);
    const crown=ink(sleeve,'Sleeve crown',j.b.copy);
    const atCrown=Math.min(distance(ends[0],crown),distance(ends.at(-1)!,crown))<.01;
    if(j.mechanics==='ease'){
      assert.ok(atCrown);
      near(cap-host,front?13:2);
    }else{
      assert.equal(j.mechanics,'match');
      assert.ok(!atCrown);
      near(host,72);near(cap,72);
    }
  }
  for(const key of [ids.sleeve,ids.liningSleeve]){
    const pc=piece(p,key),fore=length(pc,'capFront'),rear=length(pc,'capBack');
    assert.ok(Math.abs(fore-(fore+rear)/2)>5);
    for(const n of [0,1]){
      near(distance(ink(pc,'Sleeve crown',n),pc.geometry!.edges[0].to),0);
      for(const [label,side,f] of [['Front pitch','capFront',72/fore],
        ['Back pitch','capBack',1-72/rear],['Second back pitch','capBack',1-68/rear]] as const)
        near(distance(ink(pc,label,n),locateRef(edge(pc,side,n),pc,f).point),0);
    }
  }
  const svg=buildStandaloneSvg(p,{showSeamAllowance:true,multiSize:false});
  assert.match(svg,/<title>Sleeve crown<\/title>/);
  assert.match(svg,/<title>Second back pitch<\/title>/);
  const revised=reopen(draft('Lengthen sleeves by 25 mm',p));
  for(const k of [ids.sleeve,ids.liningSleeve]){
    const before=piece(p,k),after=piece(revised,k);
    near(after.heightMm-before.heightMm,25);
    assert.deepEqual(after.geometry!.edges.slice(0,2),before.geometry!.edges.slice(0,2));
    assert.deepEqual(ink(after,'Sleeve crown',1),ink(before,'Sleeve crown',1));
  }
  for(const k of [ids.front,ids.back,ids.band,ids.cuff])assert.equal(piece(revised,k).pathD,piece(a,k).pathD);
  const stale=structuredClone(p);
  ink(piece(stale,ids.sleeve),'Sleeve crown',1).x+=12;
  assert.ok(exportBlockers(stale).length);
});

test('folded canvas ends bridge shell to inside without participating in the working stretch',()=>{
  const a=draft(),p=reopen(draft(bands,a)),tab=piece(p,ids.bandTab);
  const b=p.draftSpec!.componentDesign!.bomber!;
  assert.equal(p.draftSpec!.fabricType,'denim');
  assert.equal(b.ribStretchPercent,50);
  near(b.bandReductionPercent!,100/6);near(b.bandSpanMm!,1219.2);near(b.bandLengthMm!,1016);
  near(piece(p,ids.band).widthMm,1016);near(tab.widthMm,50.8);
  assert.equal(tab.cutQty,2);assert.equal(tab.mirror,true);
  assert.match(tab.materialSpec!,/canvas/);
  assert.deepEqual(tab.constructionMarks!.filter(m=>m.label==='Fold woven tab here').map(m=>m.copy),[0,1]);
  const g=graph(p);
  for(const j of g.joins.filter(j=>!j.overlay&&j.a.piece===ids.bandTab)){
    assert.equal(j.mechanics,'match');
    near(measureRef(j.a,tab),measureRef(j.b,piece(p,j.b.piece)));
  }
  const ribs=g.joins.filter(j=>!j.overlay&&j.a.piece===ids.band);
  assert.equal(ribs.length,10);
  for(const j of ribs){
    assert.equal(j.mechanics,'stretch');
    near(measureRef(j.b,piece(p,j.b.piece))/measureRef(j.a,piece(p,ids.band)),1.2,.0001);
  }
  const paths=g.openings.filter(o=>o.label.includes('zipper path'));
  assert.equal(paths.length,2);
  for(const [i,path] of paths.entries()){
    assert.equal(path.refs[1].piece,ids.bandTab);
    assert.equal(path.refs[1].copy,i);
    near(path.refs.reduce((n,ref)=>n+measureRef(ref,piece(p,ref.piece)),0),609.6);
  }
  assert.equal(bomberTopstitch(p,piece(p,ids.band),1,'construction')!.length,0);
  assert.equal(bomberTopstitch(p,tab,1,'construction')!.filter(g=>g.userData.trimEdge).length,3);
  const longer=draft('Widen both end tabs by 30 mm. Waistband reduction 12%.',p);
  near(piece(longer,ids.bandTab).widthMm,80.8);
  near(piece(longer,ids.band).widthMm,(1320.8-2*80.8)*.88);
  assert.equal(graph(longer).joins.filter(j=>!j.overlay&&j.a.piece===ids.bandTab&&j.b.piece===ids.liningFront).length,2);
  const exact=draft('Waistband rib length 1010 mm.',longer);
  near(piece(exact,ids.band).widthMm,1010);
  const removed=draft('Remove both end tabs and reset the waistband',exact);
  assert.ok(!piece(removed,ids.bandTab));
  assert.equal(piece(removed,ids.band).pathD,piece(a,ids.band).pathD);
  assert.throws(()=>draft('Waistband stretch 60%',p),/tested 50%/);
  assert.throws(()=>draft('Waistband reduction 30%',p),/relaxed room/);
  assert.throws(()=>draft('Waistband reduction 12% and waistband stretch 18%',p),/one way/);
});

test('a trim-only edit keeps a prior shell even when a planner proposes different body dimensions',()=>{
  const a=draft(),request=bands+' '+inset+' '+shape;
  const c=conceptOf(a.draftSpec)!;
  if(c.tool.method!=='fitted')throw Error('Missing fitted shell');
  const proposed={...c,height:620,tool:{...c.tool,sweep:1500,lining:false,pockets:false}};
  const {spec}=construct(proposed,{request,prior:a.draftSpec,units:'in',locks:{},source:'prompt',provider:'openai'});
  const p=draftLocalPattern(spec);
  assertRevision(a,p,request);
  assert.deepEqual(exportBlockers(p),[]);
  const b=p.draftSpec!.componentDesign!.bomber!;
  near(b.shoulderToHemMm,a.draftSpec!.componentDesign!.bomber!.shoulderToHemMm);
  near(b.bandSpanMm!,1219.2);
  near(b.collarSetbackMm!,9.525);
  near(b.frontCapEaseMm!,13);near(b.backCapEaseMm!,2);
  assert.equal(piece(a,ids.back).pathD,piece(p,ids.back).pathD);
  assert.deepEqual(p.draftSpec!.stitch,a.draftSpec!.stitch);
  assert.deepEqual(readLocks('A tab 45 mm wide and 60 mm tall.'),{width:45,height:60});
  assert.deepEqual(readLocks('A rib band 260 mm wide.'),{width:260});
  assert.deepEqual(readLocks('A jacket with 45 mm wide canvas end tabs, 600 mm tall overall.'),{height:600});
  assert.deepEqual(readLocks('Set the tab width to 45 mm',a.draftSpec),a.draftSpec!.cloudDesign!.locks);
});

test('the assembled tab seams, collar ends and crown register on both physical copies',()=>{
  const p=draft(brief+' '+inset+' '+bands+' '+shape);
  const design=p.draftSpec!.componentDesign!;
  for(const mode of ['construction','relaxed'] as const){
    const surfaces=new Map(design.panels.map(panel=>{
      if(panel.form.kind!=='outline')throw Error('Missing original geometry.');
      const model=bomberAssembly(p,piece(p,panel.id),1,mode)!;
      const ranges=sampleGeometry(panel.form.geometry).ranges;
      assert.ok(Array.from(model.geometry.getAttribute('position').array).every(Number.isFinite));
      return [panel.id,{model,ranges}] as const;
    }));
    function ends({panel,edge,copy}:typeof design.joins[number]['a']){
      const {model,ranges}=surfaces.get(panel)!;
      const {start,end}=ranges.get(edge)!;
      const pos=model.seamLineGeometry.getAttribute('position');
      const mirror=model.instances[copy].mirrorX?-1:1;
      return [start,end].map(k=>[mirror*pos.getX(k),pos.getY(k),pos.getZ(k)]);
    }
    for(const {a,b,orientation} of design.joins){
      const host=ends(a),guest=ends(b);
      if(orientation==='opposite')guest.reverse();
      host.forEach((v,i)=>assert.ok(Math.hypot(...v.map((x,k)=>x-guest[i][k]))<=5,a.edge+' + '+b.edge));
    }
    for(const {model} of surfaces.values()){model.geometry.dispose();model.seamLineGeometry.dispose();}
  }
});

test('Fit & fabric controls preserve untouched values, combine entered measurements, and recalculate the rib once',()=>{
  const prior=draft(),original=JSON.stringify(prior);
  const html=renderToStaticMarkup(createElement(Adjust,{pattern:prior,cancel:()=>{},apply:()=>{}}));
  for(const name of ['Collar setback per end','Front cap ease','Back cap ease','Underarm to pitch','Width of each tab',
    'Tested rib stretch (%)','Working stretch','Reduction'])assert.ok(html.includes(name));
  const controls=bomberControls(prior)!;
  assert.equal(controls.method,'auto');
  assert.equal(bomberEdit(controls,{},'auto','shell'),undefined);
  const fields={waistTabWidthMm:50.8,collarSetbackMm:9.525,sleevePitchMm:72,backCapEaseMm:2,frontCapEaseMm:13,
    bandWorkingPercent:20,sleeveLengthMm:625};
  const edit=bomberEdit(controls,fields,'bandWorkingPercent','canvas');
  const request='Fit and fabric';
  const build=(p:Pattern,values:typeof edit)=>{
    const spec=construct(conceptOf(p.draftSpec)!,{bomberEdit:values,prior:p.draftSpec,request,units:p.unitSystem,source:'prompt',locks:{}}).spec;
    const pattern=reopen(draftLocalPattern(spec));
    assertRevision(p,pattern,request);
    assert.deepEqual(exportBlockers(pattern),[]);
    return pattern;
  };
  const p=build(prior,edit),changed=bomberControls(p)!;
  for(const [key,value] of Object.entries(fields))near(Number(changed[key as keyof typeof changed]),value);
  assert.equal(changed.waistTabFabric,'canvas');
  assert.equal(changed.method,'bandWorkingPercent');
  near(changed.bandLengthMm,1016);
  const markup=renderToStaticMarkup(createElement(Adjust,{pattern:p,cancel:()=>{},apply:()=>{}}));
  assert.ok(markup.includes('Tab fabric')&&markup.includes('Working stretch (%)'));
  const next=build(p,bomberEdit(changed,{bandLengthMm:1050},'bandLengthMm','shell'));
  const absolute=bomberControls(next)!;
  near(absolute.bandLengthMm,1050);
  assert.equal(absolute.method,'bandLengthMm');
  assert.equal(absolute.waistTabFabric,'shell');
  const reset=build(next,bomberEdit(absolute,{waistTabWidthMm:0},'auto','shell'));
  assert.equal(bomberControls(reset)!.method,'auto');
  assert.equal(piece(reset,ids.band).pathD,piece(prior,ids.band).pathD);
  assert.ok(!piece(reset,ids.bandTab));
  assert.equal(JSON.stringify(prior),original);
});

test('relative cap and band edits walk from the prior calculated dimensions',()=>{
  const p=draft(),prior=bomberControls(p)!;
  const changed=draft('Increase back cap ease by 4 mm, increase pitch marks by 10 mm, lengthen the waistband rib by 2 cm.',p);
  const next=bomberControls(changed)!;
  near(next.frontCapEaseMm,prior.frontCapEaseMm);
  near(next.backCapEaseMm,prior.backCapEaseMm+4);
  near(next.sleevePitchMm,prior.sleevePitchMm+10);
  near(next.bandLengthMm,prior.bandLengthMm+20);
  near(next.sleeveLengthMm,prior.sleeveLengthMm);
  assert.equal(piece(changed,ids.back).pathD,piece(p,ids.back).pathD);
});
