import assert from 'node:assert/strict';
import {test} from 'node:test';
import {DOMImplementation, DOMParser, XMLSerializer} from '@xmldom/xmldom';
import {processLocalIntake} from '../src/local/intake';
import {draftLocalPattern} from '../src/local/construction';
import {buildAssemblyPiece} from '../src/utils/assemblyPreview';
import {pieceFinish,swatchSize,textileSwatch} from '../src/utils/textileSwatch';
Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});

test('a saved fleece project shades its developed panels at the same fabric scale and shares sewn normals',async()=>{
  const intake=await processLocalIntake({userText:'12-inch tan fleece octopus',unitSystem:'in',history:[],rejectionCount:0});
  const pattern=draftLocalPattern(intake.confirmedSpec!);
  const design=pattern.draftSpec!.componentDesign!;
  const sectors=design.panels.filter(p=>p.form.kind==='loft-sheet');
  const [one,two]=sectors.map(p=>pattern.pieces.find(c=>c.pieceKey===p.id)!);
  assert.equal(one.assembly3D,undefined);
  assert.equal(pieceFinish(pattern,one),'minky-plush');
  assert.equal(pieceFinish(pattern,{...one,materialSpec:'cotton twill'}),'denim-twill');
  assert.equal(pieceFinish(pattern,{...one,fabricZone:'Lining'}),'satin-silk');
  assert.equal(pieceFinish(pattern,{...one,fabricZone:'Lining',materialSpec:'cotton voile'}),'woven-cotton');
  const mesh=(piece:typeof one)=>buildAssemblyPiece(pattern,piece,1).geometry;
  const [a,b]=[mesh(one),mesh(two)];
  const cols=12,stride=cols+1, pa=a.getAttribute('position'),uv=a.getAttribute('uv');
  assert.ok(Math.abs(100*(uv.getX(cols)-uv.getX(0))-Math.hypot(pa.getX(cols)-pa.getX(0),pa.getZ(cols)-pa.getZ(0)))<.01);
  assert.ok(uv.getY(pa.count-1)>1,'The texture repeats with real panel length.');
  const an=a.getAttribute('normal'),bn=b.getAttribute('normal');
  for(let i=0;i<pa.count;i+=stride){
    assert.ok(Math.hypot(an.getX(i+cols)-bn.getX(i), an.getY(i+cols)-bn.getY(i), an.getZ(i+cols)-bn.getZ(i))<1e-5);
  }
  const tile=textileSwatch('minky-plush');
  assert.equal(tile,textileSwatch('minky-plush'));
  assert.equal(tile.length,swatchSize*swatchSize);
  assert.notDeepEqual(tile,textileSwatch('denim-twill'));
  a.dispose();b.dispose();
});

test('the proposed underside stock reaches physical cut copies, BOM, viewer and the saved design',async()=>{
  const {readFileSync}=await import('node:fs');
  const {buildCloudSpec}=await import('../src/ai/compile');
  const {readProjectJson}=await import('../src/local/libraryFormat');
  const {pieceColor}=await import('../src/utils/assemblyPreview');
  const {suggestUndersideColor}=await import('../src/local/contrastFabric');
  const {planRevision}=await import('../worker/revision');
  const fixture=JSON.parse(readFileSync('docs/qa/studio-repair/cloud-revision-plan.json','utf8')).records[0].response;
  const saved={version:1 as const,locks:{height:304.8},proposal:structuredClone(fixture.proposal),grounding:fixture.grounding};
  saved.proposal.shape.contrast=true;
  saved.proposal.shape.undersideColor='#bae4e9';
  const draft=draftLocalPattern(buildCloudSpec(saved,'mm','prompt'));
  const reopened=readProjectJson(JSON.stringify(draft));
  for(const pattern of [draft,reopened]){
    const contrast=pattern.pieces.filter(p=>p.fabricZone==='Contrast');
    assert.equal(contrast.length,9);
    for(const p of contrast){
      assert.equal(pieceColor(p,pattern),'#bae4e9');
      assert.match(p.materialSpec!,/#bae4e9/);
    }
    assert.ok(pattern.techPack.materials.some(row=>row.spec.includes('#bae4e9')));
  }
  const ctx={units:'mm' as const,request:'Change only the underside to cherry red.',history:[],locks:saved.locks,prior:saved};
  const revision=await planRevision(ctx,async()=>({decision:'edit',operations:[],message:'',undersideColor:'#bb1022'}));
  assert.equal(revision?.result.kind,'plan');
  if(revision?.result.kind!=='plan')throw Error('Missing swatch revision');
  assert.deepEqual(revision.result.proposal,{...saved.proposal,shape:{...saved.proposal.shape,undersideColor:'#bb1022'}});
  assert.equal(saved.proposal.shape.undersideColor,'#bae4e9');
  assert.notEqual(suggestUndersideColor('#ffffff'),suggestUndersideColor('#10263a'));
});

test('upright cut quarters meet at all four sewn rails, both root banks, and a common raised nose',async()=>{
  const {readFileSync}=await import('node:fs');
  const {buildCloudSpec}=await import('../src/ai/compile');
  const {proposalSchema}=await import('../src/ai/protocol');
  const {loftRing}=await import('../src/local/developable/loft');
  const {plushCamera}=await import('../src/utils/plushCamera');
  const proposal=proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-octopus-crossing.json','utf8')));
  if(proposal.shape.kind!=='surface')throw Error();
  proposal.shape.limbs.forEach(arm=>Object.assign(arm,{curlPlane:'upright',curl:65}));
  const graph=buildCloudSpec({version:1,proposal,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}},'mm','prompt');
  const pattern=draftLocalPattern(graph),design=graph.componentDesign!;
  assert.equal(pattern.validation.passed,true);
  const ring=loftRing(design.lofts![0],0);
  const overview=plushCamera(design);
  for(let i=0;i<ring.length;i++) {
    const a=ring[i],b=ring[(i+1)%ring.length];
    const outward=Math.atan2(b[2]-a[2],a[0]-b[0]);
    const clearance=Math.abs(Math.atan2(Math.sin(outward-overview.azimuth),Math.cos(outward-overview.azimuth)));
    assert.ok(clearance>18*Math.PI/180,'The first view should see between the eight sewn arm attachments.');
  }
  const cuts=pattern.pieces.filter(p=>p.pieceKey.startsWith('limb-1-'));
  assert.equal(cuts.length,4);
  const [dl,dr,vl,vr]=['dorsal-left','dorsal-right','ventral-left','ventral-right'].map(id=>{
    const piece=cuts.find(p=>p.pieceKey.endsWith(id))!;
    assert.equal(piece.fabricZone,id.startsWith('dorsal')?'Main':'Contrast');
    return buildAssemblyPiece(pattern,piece,1).geometry;
  });
  const xyz=(geometry:typeof dl,i:number)=>{
    const v=geometry.getAttribute('position');return [v.getX(i),v.getY(i),v.getZ(i)];
  };
  const dist=(a:number[],b:number[])=>Math.hypot(...a.map((v,i)=>v-b[i]));
  const count=dl.getAttribute('position').count,stride=9;
  for(let i=0;i<count;i+=stride){
    assert.ok(dist(xyz(dl,i),xyz(vl,i))<.001 && dist(xyz(dr,i),xyz(vr,i))<.001);
    assert.ok(dist(xyz(dl,i+8),xyz(dr,i+8))<.001 && dist(xyz(vl,i+8),xyz(vr,i+8))<.001);
  }
  const form=design.panels.find(p=>p.id==='limb-1-dorsal-left')!.form;
  if(form.kind!=='swept-appendage')throw Error();
  const [left,right]=loftRing(design.lofts![0],0);
  const center=proposal.shape.limbs[0].center;
  const hostCenter=left.map((n,j)=>n+(right[j]-n)*center);
  assert.ok(dist(xyz(dl,8),hostCenter)<.001 && dist(xyz(dr,8),hostCenter)<.001);
  assert.ok(Math.abs(dist(xyz(dl,0),xyz(dr,0))-form.mouth)<.001);
  const nose=xyz(dl,count-1);
  assert.ok(nose[1]>80 && nose[1]<proposal.dimensions.height);
  for(const panel of [dl,dr,vl,vr]) {
    assert.ok(dist(xyz(panel,count-1),nose)<.001);
    const uv=panel.getAttribute('uv');
    assert.ok(Math.abs(100*Math.hypot(uv.getX(8)-uv.getX(0),uv.getY(8)-uv.getY(0))-form.mouth/2)<.001);
    panel.dispose();
  }
});
