import {sewingEvidence} from '../src/ai/sewingEvidence';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {buildCloudSpec} from '../src/ai/compile';
import {blocks,type GarmentPlan} from '../src/ai/garmentPlan';
import {developStrip,distance3} from '../src/local/developable/panelStrip';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import type {SavedDesign} from '../src/ai/protocol';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {garmentStitches} from '../src/utils/garmentAssembly';
import {distance} from '../src/local/developable/geometry';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

function sample(style:GarmentPlan['style'],block:GarmentPlan['block']='A'):SavedDesign {
  const b=blocks[block],dress=style==='bridal-slip';
  return {version:1,locks:{},grounding:{observations:[],uncertainties:[]},proposal:{
    version:1,name:dress?'Bridal fitting toile':'Panelled bomber fitting toile',material:dress?'satin':'twill',color:'#8f776d',
    dimensions:{width:400,height:dress?1390:600,depth:250},
    shape:{kind:'garment',style,block,lengthMm:dress?1390:600,bustEaseMm:dress?50:160,waistEaseMm:dress?30:180,
      hipEaseMm:dress?55:80,hemSweepMm:dress?1850:b.hip+90}}};
}

for (const style of ['bridal-slip','bomber'] as const) test(style+' uses the same edge lengths in assembly, cutting outlines and closure',()=>{
  for (const block of ['A','B'] as const){
    const draft=draftLocalPattern(buildCloudSpec(sample(style,block),'mm','prompt'));
    assert.deepEqual(exportBlockers(draft),[]);
    const plan=draft.draftSpec!.componentDesign!;
    assert.equal(plan.panels.length,style==='bomber'?29:14);
    for (const p of plan.panels){
      assert.equal(p.form.kind,'developed-strip');
      if(p.form.kind!=='developed-strip')throw Error('missing surface');
      const {flat,triangles}=developStrip(p.form.rows),world=p.form.rows.flat();
      for(let i=0;i<triangles.length;i+=3){
        const face=triangles.slice(i,i+3);
        face.forEach((a,n)=>{
          const b=face[(n+1)%3];
          assert.ok(Math.abs(distance3(world[a],world[b])-Math.hypot(flat[a].x-flat[b].x,flat[a].y-flat[b].y))<1e-7);
        });
      }
    }
    assert.ok(plan.joins.every(j=>j.orientation==='opposite'));
    const zipper=plan.joins.filter(j=>j.zipperMm);
    assert.equal(zipper.length,1);
    assert.equal(zipper[0].zipperStyle,style==='bomber'?'separating':'invisible');
    const review=sewingEvidence(draft)!;
    assert.equal(review.closures?.length,1);
    const closure=review.closures![0];
    assert.equal(closure.kind,style==='bomber'?'separating zipper':'invisible zipper');
    assert.deepEqual([closure.panelA,closure.panelB],[zipper[0].a.panel,zipper[0].b.panel]);
    for (const edge of closure.edgeLengthsMm) assert.ok(Math.abs(edge-closure.usableTeethMm)<=1);

    const stitchLines = draft.pieces.flatMap(piece=>garmentStitches(draft,piece,1) ?? []);
    // One continuous topstitched edge for each of 16 body and 10 sleeve
    // hems, plus the two exposed tapes. A concealed back zipper stays hidden.
    assert.equal(stitchLines.length,style==='bomber'?28:0);
    for(const line of stitchLines) {
      assert.ok(Array.from(line.getAttribute('position').array).every(Number.isFinite));
      line.dispose();
    }
    assert.ok(draft.techPack.notions.some(n=>/zipper/i.test(n.item)));
    if(style==='bomber'){
      assert.ok(draft.techPack.notions.some(n=>n.item==='Waist elastic'));
      assert.ok(draft.techPack.assemblySteps.some(step=>/Thread 25 mm elastic/.test(step.instruction)));
    }
    assert.deepEqual(readProjectJson(JSON.stringify(draft)).pieces.map(p=>p.pathD),draft.pieces.map(p=>p.pathD));
    assert.match(buildStandaloneSvg(draft,{showSeamAllowance:true,multiSize:false}),/<svg/);
  }
});

test('entered bust, waist and hip through the saved design govern the actual worn girths',()=>{
  const design=sample('bridal-slip');
  design.garmentMeasurements={...blocks.A,bust:968,waist:812,hip:1002};
  design.garmentMeasuredFields=['bust','waist','hip'];
  const spec=buildCloudSpec(design,'mm','prompt');
  const gores=spec.componentDesign!.panels.filter(p=>p.id.startsWith('gore'));
  const girth=(row:number)=>gores.reduce((sum,p)=>sum+(p.form.kind==='developed-strip'?distance3(...p.form.rows[row]):0),0);
  assert.ok(Math.abs(girth(2)-(1002+55))<1e-6);
  assert.ok(Math.abs(girth(3)-(812+30))<1e-6);
  assert.ok(Math.abs(girth(5)-(968+50))<1e-6);
  const revision=buildCloudSpec(sample('bridal-slip'),'mm','prompt',spec);
  assert.deepEqual(revision.cloudDesign?.garmentMeasurements,design.garmentMeasurements);
  assert.deepEqual(revision.cloudDesign?.garmentMeasuredFields,design.garmentMeasuredFields);
  const impossible=sample('bomber','B');
  if(impossible.proposal.shape.kind==='garment')impossible.proposal.shape.hemSweepMm=700;
  assert.throws(()=>buildCloudSpec(impossible,'mm','prompt'),/hem must clear hips/);
});

test('a bomber collar reaches the center front and the developed sleeve walks the supplied shoulder-to-wrist length',()=>{
  for(const arm of [440,540,665]){
    const design=sample('bomber');
    if(design.proposal.shape.kind!=='garment')throw Error('Expected a garment.');
    design.proposal.shape.collarHeightMm=42;
    design.garmentMeasurements={...blocks.A,arm};
    design.garmentMeasuredFields=['arm'];
    const draft=draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
    assert.deepEqual(exportBlockers(draft),[]);
    const plan=draft.draftSpec!.componentDesign!;
    const rowsOf=(id:string)=>{
      const form=plan.panels.find(p=>p.id===id)!.form;
      if(form.kind!=='developed-strip')throw Error(id);
      return form.rows;
    };
    const collar=rowsOf('stand');
    const collarBase=collar.map(row=>row.reduce((a,b)=>a[1]<b[1]?a:b));
    for(const end of [collarBase[0],collarBase.at(-1)!]){
      const zip=rowsOf('shell1').at(-1)!.find(v=>v[0]===0);
      assert.deepEqual(end,zip,'Collar starts and ends at the zipper');
    }
    assert.equal(Math.abs(collar[0][0][1]-collar[0][1][1]),42);
    assert.ok(plan.joins.filter(j=>j.a.panel==='stand'||j.b.panel==='stand').length>=6);
    const sleeve=rowsOf('arm1s5'),flat=developStrip(sleeve).flat;
    // Walk the center line on the printed strip. Its mounting edge lies
    // outside the wearer's shoulder by the small extension in the yoke.
    const mid=(a:typeof flat[number],b:typeof flat[number])=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
    let flatSleeve=0;
    for(let i=0;i<flat.length-2;i+=2){
      const cross=mid(flat[i+1],flat[i+2]);
      flatSleeve+=distance(mid(flat[i],flat[i+1]),cross)+distance(cross,mid(flat[i+2],flat[i+3]));
    }
    const yoke=rowsOf('shoulder1');
    const centers=[0,1].map(i=>yoke[0][i].map((v,k)=>(v+yoke[1][i][k])/2));
    const [inside,outside]=centers.sort((a,b)=>a[0]-b[0]);
    const fraction=(outside[0]-blocks.A.shoulder/2)/(outside[0]-inside[0]);
    const extension=Math.hypot(...outside.map((v,k)=>v-inside[k]))*fraction;
    assert.ok(Math.abs(flatSleeve+extension-arm)<1e-6);
  }
});

test('front bust measurements and neckline edits alter the bridal cutting pieces at fixed total girth and shoulder height',()=>{
  const design=sample('bridal-slip');
  if(design.proposal.shape.kind!=='garment')throw Error('Expected a garment.');
  const baseline=draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
  design.garmentMeasurements={...blocks.A,frontBustArc:500};
  design.garmentMeasuredFields=['frontBustArc'];
  const spec=buildCloudSpec(design,'mm','prompt');
  const fitted=draftLocalPattern(spec);
  const gores=spec.componentDesign!.panels.filter(p=>p.id.startsWith('gore'));
  let front=0,back=0;
  for(const panel of gores){
    if(panel.form.kind!=='developed-strip')throw Error('Expected a developed strip.');
    const ring=panel.form.rows[5],flat=developStrip(panel.form.rows).flat;
    const width=distance(flat[10],flat[11]);
    if(ring[0][2]+ring[1][2]>0)front+=width;
    else back+=width;
  }
  const finished=blocks.A.bust+50;
  assert.ok(Math.abs(front-finished*500/blocks.A.bust)<1e-6);
  assert.ok(Math.abs(back-finished*(blocks.A.bust-500)/blocks.A.bust)<1e-6);
  assert.notDeepEqual(fitted.pieces.map(p=>p.pathD),baseline.pieces.map(p=>p.pathD));
  design.proposal.shape.necklineDropMm=65;
  const revised=draftLocalPattern(buildCloudSpec(design,'mm','prompt',spec));
  const rows=revised.draftSpec!.componentDesign!.panels.find(p=>p.id==='gore1')!.form;
  if(rows.kind!=='developed-strip')throw Error('Expected gown panel');
  assert.equal(Math.abs(rows.rows.at(-1)![0][1]-rows.rows.at(-1)![1][1]),65);
  assert.equal(revised.draftSpec!.scaleMm.height,1390);
  assert.deepEqual(exportBlockers(revised),[]);
  const gownPanels=revised.pieces.filter(piece=>piece.pieceKey.startsWith('gore'));
  for(const [label,expected] of [['Bust line',950],['Waist line',775],['Hip line',985]] as const){
    const length=gownPanels.reduce((sum,piece)=>{
      const marks=piece.constructionMarks?.filter(m=>m.label===label);
      assert.equal(marks?.length,1);
      return sum+distance(marks![0].points[0],marks![0].points[1]);
    },0);
    assert.ok(Math.abs(length-expected)<1e-6);
  }
  const svg=buildStandaloneSvg(revised,{showSeamAllowance:true,multiSize:false});
  assert.match(svg,/<title>Bust line<\/title>/);
  assert.match(svg,/<title>Hip line<\/title>/);
  assert.notEqual(revised.pieces[0].pathD,fitted.pieces[0].pathD);
  assert.deepEqual(readProjectJson(JSON.stringify(fitted)).pieces.map(p=>p.pathD),fitted.pieces.map(p=>p.pathD));
  design.garmentMeasurements.frontBustArc=730;
  assert.throws(()=>buildCloudSpec(design,'mm','prompt'),/front bust arc and remaining back arc/);
});

test('elastic gathering preserves the width of each physical casing and keeps adjacent fabric edges joined',async()=>{
  const {relaxedCasing}=await import('../src/utils/elasticAssembly');
  const {Vector3}=await import('three');
  const d=draftLocalPattern(buildCloudSpec(sample('bomber'),'mm','prompt'));
  for(const [prefix,row] of [['shell',0],['arm1s',2],['arm2s',2]] as const){
    const panels=d.draftSpec!.componentDesign!.panels.filter(p=>p.id.startsWith(prefix));
    let furthestContraction=0;
    const points=new Map<string,InstanceType<typeof Vector3>>();
    for(const panel of panels){
      if(panel.form.kind!=='developed-strip')throw Error('Expected sleeve or body strip');
      const pose=relaxedCasing(d,panel.id)!;
      const [a,b]=panel.form.rows[row].map(p=>new Vector3(...p));
      let previous=pose(a,0),length=0;
      for(let k=1;k<=160;k++){
        const fraction=k/160,point=pose(a.clone().lerp(b,fraction),fraction);
        length+=point.distanceTo(previous);previous=point;
      }
      assert.ok(Math.abs(length-a.distanceTo(b))<.075,'Each full gathered edge retains its cut length');
      for(const [side,p] of [a,b].entries()){
        const result=pose(p,side),key=p.toArray().join(',');
        const prior=points.get(key);
        if(prior)assert.ok(prior.distanceTo(result)<1e-6,'No open seam around cuffs or waist');
        points.set(key,result);
        furthestContraction=Math.max(furthestContraction,p.distanceTo(result));
      }
    }
    assert.ok(furthestContraction>12,'Relaxed casing must visibly draw in');
  }
});

test('curved bridal hem walks each flat gore width and shoulder strap edges reach two separate anchored ends',async()=>{
  const {bridalHemPose}=await import('../src/utils/bridalAssembly');
  const {Vector3}=await import('three');
  const d=draftLocalPattern(buildCloudSpec(sample('bridal-slip'),'mm','prompt'));
  const panels=d.draftSpec!.componentDesign!.panels;
  for(const panel of panels){
    if(panel.form.kind!=='developed-strip')throw Error('Expected gown strip');
    if(panel.id.startsWith('strap')){
      const rows=panel.form.rows,top=rows[Math.floor(rows.length/2)];
      assert.equal(rows.length,9);
      assert.equal(top[0][1],1390);
      assert.ok(rows[0][0][2]*rows.at(-1)![0][2]<0);
      assert.ok(d.draftSpec!.componentDesign!.finishes.filter(f=>f.edge.panel===panel.id).length===2);
      continue;
    }
    const pose=bridalHemPose(d,panel.id)!;
    const [a,b]=panel.form.rows[0].map(p=>new Vector3(...p));
    let length=0,prior=pose(a,0,0);
    for(let k=1;k<=128;k++){
      const t=k/128,p=pose(a.clone().lerp(b,t),t,0);
      length+=p.distanceTo(prior);prior=p;
    }
    assert.ok(Math.abs(length-a.distanceTo(b))<.003);
  }
});
