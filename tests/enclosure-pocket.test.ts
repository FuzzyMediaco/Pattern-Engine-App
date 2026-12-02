import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {draftLocalPattern} from '../src/local/construction';
import {patchPocketPlacement} from '../src/local/developable/patchPocket';
import {readProjectJson} from '../src/local/libraryFormat';
import {buildCloudSpec,geometrySignature,checkBrief} from '../src/ai/compile';
import type {Proposal} from '../src/ai/protocol';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {pieceColor} from '../src/utils/assemblyPreview';
import {planRevision} from '../worker/revision';
import {composedAssembly} from '../src/utils/composedAssembly';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const cover:Proposal={version:1,name:'Mixer cover',material:'canvas',color:'#a64553',dimensions:{width:380,depth:270,height:240},
  shape:{kind:'enclosure',silhouette:'rounded',corner:20,contour:[],base:'open',gap:70,reinforce:false}};
const base={widthMm:160,heightMm:110,topInsetMm:30,centerFraction:.5,contrast:true};
const propose=(pocket?:typeof base,shape:Partial<Extract<Proposal['shape'],{kind:'enclosure'}>>={})=>{
  if (cover.shape.kind!=='enclosure') throw Error();
  return buildCloudSpec({version:1,proposal:{...cover,shape:{...cover.shape,...shape,pocket}},locks:cover.dimensions,grounding:{observations:[],uncertainties:[]}},'mm','prompt');
};

test('external patch pocket develops a measured placement, finish, open mouth, and the same four 3D corners',()=>{
  const plain=draftLocalPattern(propose()), made=draftLocalPattern(propose(base));
  assert.deepEqual(exportBlockers(made),[]);
  assert.deepEqual(plain.pieces.map(p=>p.geometry),made.pieces.slice(0,plain.pieces.length).map(p=>p.geometry));
  const host=made.pieces.find(p=>p.pieceKey==='wall')!,patch=made.pieces.find(p=>p.pieceKey==='patch-pocket')!;
  assert.notEqual(pieceColor(patch,made),pieceColor(host,made));
  assert.equal(patch.cutQty,1);assert.equal(patch.widthMm,160);assert.equal(patch.heightMm,110);
  const g=made.constructionGraph!.sizes[0];
  const lines=g.joins.filter(j=>j.a.piece===patch.pieceKey);
  assert.equal(lines.length,3);
  const measured=lines.map(({b})=>b.kind==='line'?Math.hypot(b.points[0].x-b.points[1].x,b.points[0].y-b.points[1].y):0);
  assert.deepEqual(measured,[110,160,110]);
  assert.equal(g.finishes.find(f=>f.ref.piece===patch.pieceKey)?.allowanceMm,20);
  assert.ok(g.openings.some(o=>o.label.includes('pocket mouth')));
  assert.ok(host.constructionMarks?.some(m=>m.kind==='placement' && m.label==='Pocket bottom'));
  assert.deepEqual(patch.constructionMarks?.find(m=>m.label==='Pocket mouth stitching')?.points,[{x:0,y:8},{x:160,y:8}]);
  assert.deepEqual(patch.constructionMarks?.find(m=>m.label==='Pocket attachment stitching')?.points,
    [{x:2,y:0},{x:2,y:108},{x:158,y:108},{x:158,y:0}]);
  const assembly=composedAssembly(made,patch,1)!;
  assert.ok(assembly);
  const corners=assembly.geometry.getAttribute('position');
  assert.equal(corners.getY(0),210);assert.equal(corners.getY(2),100);
  assert.equal(corners.getX(1)-corners.getX(0),160);
  assert.equal(corners.getZ(0),136);
  const uv=assembly.geometry.getAttribute('uv');
  assert.ok(Math.abs(uv.getX(1)-uv.getX(0)-1.6)<1e-6);
  assert.ok(Math.abs(uv.getY(2)-uv.getY(0)-1.1)<1e-6);
  const titles=made.techPack.assemblySteps.map(s=>s.title);
  assert.ok(titles.indexOf('Prepare the patch pocket')<titles.indexOf('Attach the external patch pocket'));
  assert.ok(titles.indexOf('Attach the external patch pocket')<titles.indexOf('Sew seam S1'));
  assert.deepEqual(readProjectJson(JSON.stringify(made)).draftSpec?.componentDesign,made.draftSpec?.componentDesign);
  assert.match(buildStandaloneSvg(made,{showSeamAllowance:true,multiSize:false}),/External patch pocket/);
});

test('position changes modify host markings at fixed dimensions; unsafe placements block rather than shrinking the pocket',()=>{
  const orig=propose(base).componentDesign!;
  const moved=propose({...base,centerFraction:.6}).componentDesign!;
  assert.notEqual(geometrySignature(orig),geometrySignature(moved));
  const front=(p:typeof orig)=>patchPocketPlacement(p,10)!.host[0];
  assert.ok(Math.abs(front(moved).x-front(orig).x-34)<1e-7);
  for (const dims of [{...base,widthMm:330},{...base,heightMm:210},{...base,centerFraction:.93}])
    assert.throws(()=>propose(dims),/clear/);
  assert.throws(()=>propose(base,{silhouette:'ellipse'}),/straight/);
  assert.throws(()=>checkBrief(cover,{externalPocket:true}),/needs a measured/);
  assert.doesNotThrow(()=>checkBrief(cover,{corners:4}));
  assert.throws(()=>checkBrief(cover,{corners:5}),/5 polygon corners/);
  const polygon=propose(base,{silhouette:'polygon',contour:[[0,0],[1,0],[.8,1],[.1,1]]});
  assert.deepEqual(exportBlockers(draftLocalPattern(polygon)),[]);
});

test('a targeted provider revision changes the opening while retaining its location and the confirmed cover size',async()=>{
  const before=propose(base).cloudDesign!;
  const revision=await planRevision({request:'Widen the patch pocket by 30 mm.',prior:before,history:[],locks:before.locks,units:'mm'},
    async()=>({decision:'edit',operations:[{field:'pocketWidthMm',index:-1,operation:'add',value:30}],message:''}));
  assert.equal(revision?.result.kind,'plan');
  if(revision?.result.kind!=='plan') throw Error('Pocket revision failed');
  const next=revision.result.proposal;
  assert.deepEqual(next.dimensions,before.proposal.dimensions);
  assert.equal(next.shape.kind,'enclosure');
  if(next.shape.kind!=='enclosure') throw Error('Wrong enclosure kind');
  assert.deepEqual(next.shape.pocket,{...base,widthMm:190});
  const saved={...before,proposal:next};
  const bundle=draftLocalPattern(buildCloudSpec(saved,'mm','prompt'));
  assert.deepEqual(exportBlockers(bundle),[]);
  assert.equal(bundle.pieces.find(p=>p.pieceKey==='patch-pocket')!.widthMm,190);
});
