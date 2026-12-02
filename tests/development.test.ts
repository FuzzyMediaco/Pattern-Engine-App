import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { buildIntakeSpec } from '../src/local/intake';
import { draftLocalPattern } from '../src/local/construction';
import { checkConstruction } from '../src/local/constructionGraph';
import { starterDesign } from '../src/local/developable/starters';
import { loftDesign } from '../src/local/developable/loftDesign';
import { exampleLoft, unfoldLoft, loftCircumferenceLoss } from '../src/local/developable/loft';
import { fittedSkirt } from '../src/local/developable/fit';
import { loftMesh, supportedLoft } from '../src/local/developable/loftAssembly';
import { solveFabric } from '../src/local/developable/cloth';
import { exportBlockers } from '../src/utils/exportReadiness';
import { readProjectJson } from '../src/local/libraryFormat';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const spec=buildIntakeSpec('components','component design','mm');
const tape={bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:true};

test('loft unrolling preserves all three measured triangle sides and controls target discretization',()=>{
  const target=exampleLoft();
  target.stations.push({height:440,width:180,depth:140,across:20,forward:16});
  for(let sector=0;sector<target.sides;sector++){
    const {flat,vertices,triangles}=unfoldLoft(target,sector);
    for(let i=0;i<triangles.length;i++){
      const j=i%3===2?i-2:i+1;
      const [a,b]=[triangles[i],triangles[j]];
      const space=Math.hypot(...vertices[a].map((v,k)=>v-vertices[b][k]));
      const paper=Math.hypot(flat[a].x-flat[b].x,flat[a].y-flat[b].y);
      assert.ok(Math.abs(space-paper)<1e-6);
    }
  }
  const levels=[6,8,12].map(sides=>loftCircumferenceLoss({...target,sides})[0].differencePercent);
  assert.ok(levels[2]<levels[1]&&levels[1]<levels[0]);
  const bad={...target,stations:[target.stations[1],target.stations[0]]};
  assert.throws(()=>unfoldLoft(bad,0),/height|rise/);
});

test('component intake names measured designs and does not turn finished waist into a body measurement',()=>{
  const plush=buildIntakeSpec('components','cross-section plush','mm');
  assert.equal(plush.objectName,'Measured cross-section plush');
  const garment=buildIntakeSpec('components','fitted skirt, finished waist 860 mm, body hip 108 cm','mm');
  assert.equal(garment.componentDesign?.fit?.bodyWaist,760);
  assert.equal(garment.componentDesign?.fit?.bodyHip,1080);
  assert.equal(garment.componentDesign?.fit?.confirmed,false);
});

test('fitted skirt keeps body measurements and ease separate from the folded dart and usable zipper',()=>{
  const draft=draftLocalPattern({...spec,componentDesign:fittedSkirt(tape)});
  assert.deepEqual(exportBlockers(draft),[]);
  const result=checkConstruction(draft);
  assert.ok(result.checks.some(c=>c.name.includes('Finished waist') && c.actual===780 && c.passed));
  assert.equal(draft.pieces.reduce((total,p)=>total+p.cutQty,0),4);
  assert.equal(draft.pieces.filter(p=>p.darts.length).length,2);
  assert.ok(draft.techPack.assemblySteps[1].instruction.includes('dart'));
  assert.ok(draft.techPack.notions.some(n=>n.item==='Invisible zipper'&&n.spec.includes('200 mm')));
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(draft))),[]);
  const larger={...tape,bodyHip:1080,bodyWaist:850};
  const graded=draftLocalPattern({...spec,componentDesign:fittedSkirt(tape),gradingStyle:'multi-size',
    componentSizes:[{label:'Larger',design:fittedSkirt(larger)}]});
  assert.deepEqual(exportBlockers(graded),[]);
  assert.notDeepEqual(graded.pieces[0].gradedContours[0].darts,graded.pieces[0].gradedContours[1].darts);
});

test('unconfirmed fit, inadequate access and zipper length mismatch each block the actual export gate',()=>{
  assert.ok(exportBlockers(draftLocalPattern({...spec,componentDesign:starterDesign('fitted')})).some(e=>e.includes('Confirm')));
  const short=fittedSkirt({...tape,bodyHip:1160,zipper:140});
  assert.ok(exportBlockers(draftLocalPattern({...spec,componentDesign:short})).some(e=>e.includes('step in')));
  const wrong=fittedSkirt(tape);wrong.joins[0].zipperMm=185;
  assert.ok(exportBlockers(draftLocalPattern({...spec,componentDesign:wrong})).some(e=>e.includes('matching zipper opening')));
});

test('branched plush registers both ends of each limb and blocks overlap or too little closed seam',()=>{
  const design=starterDesign('creature');
  const draft=draftLocalPattern({...spec,componentDesign:design,fabricType:'Fleece'});
  assert.deepEqual(exportBlockers(draft),[]);
  assert.equal(draft.pieces.length,14);
  const joins=draft.constructionGraph!.sizes[0].joins.filter(j=>j.registerEnds);
  assert.equal(joins.length,4);
  assert.ok(draft.pieces.filter(p=>p.pieceKey.startsWith('limb')).some(p=>p.constructionMarks?.some(m=>m.label.endsWith(' A'))));
  assert.ok(draft.techPack.assemblySteps.some(step=>step.instruction.includes('turning and filling')));
  const changed=structuredClone(design);
  changed.joins.find(j=>j.a.window)!.a.window!.spanMm=860;
  assert.throws(()=>draftLocalPattern({...spec,componentDesign:changed}),/12 mm/);
});

test('welded loft meshes preserve sewn topology, simulate gravity and retain approximate filled volume',()=>{
  for(const filled of [false,true]) {
    const pattern=draftLocalPattern({...spec,componentDesign:loftDesign(exampleLoft(),filled)});
    const plan=supportedLoft(pattern);
    assert.ok(plan);
    const mesh=loftMesh(plan);
    const incidence=new Map<string,number>();
    for(let i=0;i<mesh.triangles.length;i++){
      const a=mesh.triangles[i],b=mesh.triangles[i%3===2?i-2:i+1];
      const key=[a,b].sort().join(',');
      incidence.set(key,(incidence.get(key)??0)+1);
    }
    assert.ok([...incidence.values()].every(n=>n<=2));
    if(filled)assert.ok([...incidence.values()].every(n=>n===2));
    const a=solveFabric(mesh,'woven'), last=a.frames.at(-1)!;
    assert.ok(last.every(Number.isFinite));
    assert.ok(last.some((x,i)=>Math.abs(x-a.frames[0][i])>0.001));
    assert.ok(last.every((x,i)=>i%3!==1 || x>=a.plane-0.00001));
    assert.ok(a.maxExtension<10,'edge distortion '+a.maxExtension);
    if(filled)assert.ok(a.volumeRatio!>=0.9&&a.volumeRatio!<=1.04,'packed volume '+a.volumeRatio);
    assert.deepEqual(solveFabric(mesh,'woven').frames.at(-1),last);
  }
});
