import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec,resizeCadDesign} from '../src/ai/compile';
import {planForMethod,type SavedDesign} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {cadShapeSchema,type CadShape} from '../src/local/developable/cadSchema';
import {compileCad} from '../src/local/developable/cadCompile';
import {cadAssembly} from '../src/utils/cadAssembly';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {verifyPlanDraft} from '../worker/planDraft';
import {providerSchema} from '../worker/providerSchema';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const shell=():CadShape=>cadShapeSchema.parse({
  kind:'cad',version:1,
  parts:[
    {id:'lozenge',label:'Offset scallop case',method:'shell',size:[320,210],depth:55,plane:'front',at:[0,0,0],
      path:[[0,0],[.8,0],[1,0,1,.25],[1,.73],[1,1,.82,1],[0,1]],
      material:'Main',reverseMaterial:'Contrast',opening:'zip',openingEdge:1},
    {id:'slot',label:'Printed card pocket',method:'sheet',size:[98,61],plane:'front',at:[0,0,0],
      path:[[0,0],[1,0],[1,.68],[.96,1,.81,1],[.15,1],[0,.97,0,.68]],material:'Lining'},
  ],
  seams:[],finishes:[],onlays:[{piece:'slot',host:'lozenge-face',offset:[58,46],openingEdge:1}],
});
function saved(shape:CadShape):SavedDesign {
  return {version:1,proposal:{version:1,name:'Unknown artifact',material:'cotton',color:'#267a52',
    dimensions:{width:320,height:210,depth:55},shape},locks:{width:320,height:210,depth:55},
    grounding:{observations:[],uncertainties:[]}};
}
function polished(shape:CadShape) {
  return draftLocalPattern(buildCloudSpec(saved(shape),'mm','prompt'));
}

test('an original irregular volume and its placed pocket compile into the real printable, measured assembly',()=>{
  const program=shell();
  const draft=polished(program);
  assert.deepEqual(exportBlockers(draft),[]);
  assert.deepEqual(draft.pieces.map(p=>p.pieceKey),['lozenge-face','lozenge-back','lozenge-wall','slot']);
  const graph=draft.constructionGraph!.sizes[0];
  assert.equal(graph.openings.find(o=>o.label==='Access to Printed card pocket')?.minimumMm,98);
  assert.ok(graph.joins.some(j=>j.a.piece==='slot'&&j.b.piece==='lozenge-face'&&j.b.kind==='line'&&j.overlay==='b'));
  assert.ok(draft.techPack.notions.some(n=>n.item.toLowerCase().includes('zipper')));
  assert.ok(draft.techPack.materials.some(n=>n.item==='Contrast fabric'));
  const {width,height,depth}=draft.draftSpec!.scaleMm;
  assert.ok(Math.abs(width-320)<.2 && Math.abs(height-210)<.2 && Math.abs(depth!-55)<.3);
  for(const piece of draft.pieces){
    const built=cadAssembly(draft,piece,1)!;
    assert.ok(built.geometry.getAttribute('position').count>=3);
    assert.equal(built.instances.length,piece.cutQty);
  }
  assert.match(buildStandaloneSvg(draft,{multiSize:false,showSeamAllowance:true}),/<svg[\s\S]*<path/);
  assert.equal(verifyPlanDraft(saved(program),'mm')?.validation.passed,true);
});

test('an explicitly curved revision changes the printed face and its developed wall at locked dimensions',()=>{
  const program=shell(),before=polished(program);
  program.parts[0].path![4]=[1,.91,.91,1,.77,1];
  const after=polished(program);
  assert.deepEqual(exportBlockers(after),[]);
  assert.notEqual(before.pieces[0].pathD,after.pieces[0].pathD);
  assert.notEqual(before.pieces[2].seamAllowancePathD,after.pieces[2].seamAllowancePathD);
  assert.equal(before.pieces[3].seamAllowancePathD,after.pieces[3].seamAllowancePathD);
  assert.deepEqual(before.draftSpec!.cloudDesign?.locks,after.draftSpec!.cloudDesign?.locks);
});

test('print gate rejects an unregistered edge, a false locked dimension and a pocket crossing its host boundary',()=>{
  const invalid=shell();
  invalid.onlays[0].offset=[300,184];
  assert.throws(()=>verifyPlanDraft({...saved(invalid),locks:{}},'mm'),/fit entirely inside/);
  const tooNarrow=shell();
  tooNarrow.parts[0].size=[280,210];
  assert.throws(()=>verifyPlanDraft(saved(tooNarrow),'mm'),/assembled width is 280/);
  const detached=shell();
  detached.onlays=[];
  assert.throws(()=>verifyPlanDraft(saved(detached),'mm'),/Physical cut instances|All boundaries assigned/);
  const unknown=shell();
  unknown.finishes.push({edge:'slot.e99',treatment:'hem'});
  assert.throws(()=>compileCad(unknown,'#267a52'),/No cut edge/);
});

test('a curved padded branch shares the host opening and keeps one turning operation',()=>{
  const program=cadShapeSchema.parse({kind:'cad',version:1,parts:[
    {id:'parent',label:'Broad core',method:'padded',size:[240,155],plane:'front',at:[0,0,0],
      path:[[0,0],[1,0],[1,1],[0,1]],material:'Main',openingEdge:3},
    {id:'branch',label:'Tapered extension',method:'padded',size:[126,63],plane:'front',at:[0,0,0],
      path:[[0,0],[1,0],[1,.52,.7,1,.16,1],[0,1]],material:'Contrast',reverseMaterial:'Lining'},
  ],branches:[{host:'parent',hostEdge:2,child:'branch',rootEdge:4,center:.5}],seams:[],finishes:[],onlays:[]});
  const draft=draftLocalPattern(buildCloudSpec({...saved(program),locks:{}},'mm','prompt'));
  assert.deepEqual(exportBlockers(draft),[]);
  assert.equal(draft.pieces.length,4);
  const connections=draft.constructionGraph!.sizes[0];
  const stitched=connections.joins.filter(join=>join.a.piece.startsWith('parent-')&&join.b.piece.startsWith('branch-'));
  assert.equal(stitched.length,2);
  assert.equal(connections.openings.length,1);
  const faces=draft.pieces.map(piece=>{
    const {geometry}=cadAssembly(draft,piece,1)!;
    geometry.computeBoundingBox();
    return geometry.boundingBox!;
  });
  assert.ok(Math.abs(faces[0].max.x-faces[2].min.x)<.001);
  assert.ok(faces[2].max.x>350);
  program.branches![0].hostEdge=3;
  assert.throws(()=>compileCad(program,'#267a52'),/unused host bank/);
});

test('a curved edge cannot masquerade as the registered zipper bank',()=>{
  const program=shell();
  program.parts[0].openingEdge=2;
  assert.throws(()=>compileCad(program,'#267a52'),/straight zipper edge/);
});

test('a shorter zipper prints the stop positions and registers the surrounding seam',()=>{
  const program=shell();
  program.parts[0].zipperMm=210;
  const result=verifyPlanDraft(saved(program),'mm')!;
  assert.deepEqual(exportBlockers(result),[]);
  assert.equal(result.constructionGraph!.sizes[0].openings.find(o=>o.label.startsWith('Zipper opening'))?.minimumMm,210);
  assert.match(result.techPack.assemblySteps[2].instruction,/zipper stops/);
  program.parts[0].zipperMm=242;
  assert.throws(()=>compileCad(program,'#267a52'),/12 mm of sewn seam/);
});

test('matched lengths cannot attach spatially separated hand-drafted panels',()=>{
  const program=cadShapeSchema.parse({
    kind:'cad',version:1,
    parts:['left','right'].map((id,i)=>({id,label:id,method:'sheet',size:[100,130],plane:'front',at:[i*100,0,0],
      path:[[0,0],[1,0],[1,1],[0,1]],material:'Main'})),
    seams:[{a:'left.e2',b:'right.e4',mode:'match',orientation:'opposite'}],
    finishes:['left.e1','left.e3','left.e4','right.e1','right.e2','right.e3'].map(edge=>({edge,treatment:'hem'})),
    onlays:[],
  });
  assert.equal(verifyPlanDraft({...saved(program),locks:{}},'mm')?.validation.passed,true);
  program.parts[1].at=[100,0,70];
  assert.throws(()=>compileCad(program,'#267a52'),/70.0 mm apart/);
});

test('two open wraps join along their registered rims without doubling the edge finish',()=>{
  const program=cadShapeSchema.parse({
    kind:'cad',version:1,
    parts:[
      {id:'upper',label:'Upper volume',method:'wrap',size:[210,145],depth:35,plane:'front',at:[0,0,0],
        path:[[0,0],[1,0],[1,1],[0,1]],material:'Main'},
      {id:'lower',label:'Lower volume',method:'wrap',copyOf:'upper',size:[210,145],depth:28,plane:'front',at:[0,0,0],
        flipDepth:true,material:'Contrast'},
    ],
    seams:[1,2,3,4].map(i=>({a:'upper-wall.far-e'+i,b:'lower-wall.far-e'+i,mode:'match',
      orientation:'same',...(i===1?{turningGapMm:80}:{})})),
    onlays:[],finishes:[],
  });
  const draft=verifyPlanDraft({...saved(program),locks:{}},'mm')!;
  assert.deepEqual(exportBlockers(draft),[]);
  assert.equal(draft.pieces.length,4);
  assert.equal(draft.draftSpec!.scaleMm.depth,63);
  assert.equal(draft.constructionGraph!.sizes[0].openings[0].minimumMm,80);
  delete program.seams[0].turningGapMm;
  program.seams[0].zipperMm=180;
  const zip=verifyPlanDraft({...saved(program),locks:{}},'mm')!;
  assert.deepEqual(exportBlockers(zip),[]);
  assert.equal(zip.constructionGraph!.sizes[0].openings[0].minimumMm,180);
});

test('uniform CAD resizing preserves the adjoining stitch lengths and updates the verified envelope',()=>{
  const original=buildCloudSpec(saved(shell()),'mm','prompt');
  const larger=resizeCadDesign(original,1.25);
  assert.deepEqual(larger.scaleMm,{width:400,height:262.5,depth:68.75});
  assert.equal(larger.seamAllowanceMm,original.seamAllowanceMm);
  assert.deepEqual(exportBlockers(draftLocalPattern(larger)),[]);
});

test('Claude CAD JSON wraps a typed program while rejecting unfamiliar operations',()=>{
  const schema=planForMethod('cad');
  const codec=providerSchema(schema,'anthropic');
  const plan=saved(shell());
  const wire={kind:'plan',proposal:{...plan.proposal,shape:{kind:'cad',program:JSON.stringify(plan.proposal.shape)}},
    changes:['Drafted the case.'],grounding:plan.grounding};
  assert.deepEqual(schema.parse(codec.decode(wire)).proposal.shape,plan.proposal.shape);
  wire.proposal.shape.program='console.log("this cannot execute")';
  assert.throws(()=>codec.decode(wire),SyntaxError);
  wire.proposal.shape.program=JSON.stringify({...plan.proposal.shape,unrecognizedOperation:'replace'});
  assert.equal(schema.safeParse(codec.decode(wire)).success,false);
});
