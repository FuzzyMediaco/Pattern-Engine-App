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
