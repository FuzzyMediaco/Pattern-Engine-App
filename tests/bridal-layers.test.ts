import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildCloudSpec } from '../src/ai/compile';
import { blocks, type GarmentPlan } from '../src/ai/garmentPlan';
import type { SavedDesign } from '../src/ai/protocol';
import { draftLocalPattern } from '../src/local/construction';
import { measureRef } from '../src/local/graphBuilder';
import { readProjectJson } from '../src/local/libraryFormat';
import { exportBlockers } from '../src/utils/exportReadiness';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { garmentAssembly } from '../src/utils/garmentAssembly';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const organza={dropMm:810,ridgeMm:220,phase:.1,peaks:4};
function project(block:GarmentPlan['block'], overskirt?: GarmentPlan['overskirt'],paneling:GarmentPlan['paneling']='princess'){
  const design:SavedDesign={version:1,locks:{},grounding:{observations:[],uncertainties:[]},proposal:{
    version:1,name:'Gown',material:'satin',color:'#faf6e2',dimensions:{width:400,height:1390,depth:250},
    shape:{kind:'garment',style:'bridal-slip',block,lengthMm:1390,bustEaseMm:50,waistEaseMm:30,
      hipEaseMm:55,hemSweepMm:1850,paneling,overskirt}}};
  return draftLocalPattern(buildCloudSpec(design,'mm','prompt'));
}

test('the slip and organza have matching numbered waist runs and a free zip opening',()=>{
  for(const block of ['A','B'] as const){
    const draft=project(block,organza), graph=draft.constructionGraph!.sizes[0];
    const pieces=new Map(draft.pieces.map(p=>[p.pieceKey,p]));
    assert.equal(pieces.size,14);
    assert.deepEqual(exportBlockers(draft),[]);
    assert.deepEqual(readProjectJson(JSON.stringify(draft)).pieces.map(p=>p.pathD),draft.pieces.map(p=>p.pathD));
    const waist=graph.joins.filter(j=>/^W\d+$/.test(j.id));
    const straps=graph.joins.filter(j=>/^Strap /.test(j.id));
    assert.equal(waist.length,8);
    assert.equal(straps.length,4);
    assert.equal(new Set(waist.map(j=>j.a.piece)).size,4);
    let circumference=0;
    for(const j of [...waist,...straps]){
      const a=measureRef(j.a,pieces.get(j.a.piece)!);
      const b=measureRef(j.b,pieces.get(j.b.piece)!);
      assert.ok(Math.abs(a-b)<.01,j.id);
      assert.equal(j.registerEnds,true);
      if(j.id.startsWith('W'))circumference+=a;
      else assert.ok(Math.abs(a-26)<.01);
    }
    assert.ok(Math.abs(circumference-blocks[block].waist-30)<.01);
    const openings=graph.finishes.filter(f=>f.label==='Open centre back');
    assert.deepEqual(openings.map(e=>e.ref.piece),['overskirt2','overskirt3']);
    assert.ok(openings.every(e=>e.allowanceMm===6));
    assert.match(draft.techPack.estimatedYardage,/Organza/);
    assert.ok(draft.techPack.notions.some(n=>/stay tape/.test(n.item)));
    assert.ok(draft.techPack.assemblySteps.some(step=>/both zipper tapes/.test(step.instruction)));
    assert.ok(draft.techPack.assemblySteps.length<24);
    assert.equal(draft.techPack.assemblySteps.filter(s=>/Level and hem/.test(s.title)).length,1);
  }
});

test('a rotated ridge redraws the physical organza hems, while keeping the fitted shell unchanged',()=>{
  const a=project('A',organza), b=project('A',{...organza,phase:.54,peaks:5});
  const plain=project('A');
  assert.deepEqual(exportBlockers(b),[]);
  assert.deepEqual(exportBlockers(plain),[]);
  assert.equal(plain.pieces.length,10);
  for(const [i, piece] of a.pieces.entries()){
    if(!piece.pieceKey.startsWith('overskirt')){
      assert.equal(b.pieces[i].pathD,piece.pathD);
      assert.equal(plain.pieces[i].pathD,piece.pathD);
      continue;
    }
    assert.notEqual(b.pieces[i].pathD,piece.pathD);
    assert.notEqual(b.pieces[i].seamAllowancePathD,piece.seamAllowancePathD);
    const geometry=garmentAssembly(a,piece,1,'construction')!.geometry;
    const flat=geometry.getAttribute('stitchMm'),world=geometry.getAttribute('position');
    for(let j=0;j<flat.count;j++){
      assert.ok(piece.verticesMm.some(p=>Math.hypot(p.x-flat.getX(j),p.y-flat.getY(j))<.001));
      if(j%2===1){
        const drop=world.getY(j-1)-world.getY(j);
        assert.ok(drop>=589.99 && drop<=810.01);
      }
    }
    geometry.dispose();
  }
  const svg=buildStandaloneSvg(a,{showSeamAllowance:true,multiSize:false});
  assert.match(svg,/organza overskirt/i);
  assert.match(svg,/W1\b/);
  assert.notEqual(svg,buildStandaloneSvg(b,{showSeamAllowance:true,multiSize:false}));
});

test('earlier gored shape still accepts a registered overlay, contradictory lengths remain blocked',()=>{
  assert.deepEqual(exportBlockers(project('A',organza,'gored')),[]);
  assert.throws(()=>project('A',{...organza,dropMm:1190}),/below the dress/);
  assert.throws(()=>project('A',{...organza,dropMm:260}),/at least 100 mm/);
});

test('fractional phase never flattens opposite ridges into paired tabs',()=>{
  for(const peaks of [2,3,4,5,6]){
    const draft=project('A',{...organza,phase:peaks/48,peaks});
    assert.deepEqual(exportBlockers(draft),[]);
    const layer=draft.draftSpec!.componentDesign!.panels.filter(p=>p.id.startsWith('overskirt'));
    const heights=layer.flatMap(p=>p.form.kind==='developed-strip'?p.form.rows.slice(0,-1).map(row=>row[1][1]):[]);
    assert.equal(heights.length,24);
    assert.equal(heights.filter((h,i)=>h>heights[(i+1)%24]&&h>heights[(i+23)%24]).length,peaks);
    assert.ok(heights.every((h,i)=>Math.abs(h-heights[(i+1)%24])>2));
  }
});
