import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {buildCloudSpec} from '../src/ai/compile';
import {sewingEvidence} from '../src/ai/sewingEvidence';
import {proposalSchema} from '../src/ai/protocol';
import {draftLocalPattern} from '../src/local/construction';
import {measureRef} from '../src/local/constructionGraph';
import {readProjectJson} from '../src/local/libraryFormat';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {exportBlockers} from '../src/utils/exportReadiness';
import {developAppendage, type Appendage} from '../src/local/developable/appendage';
import {sampleGeometry} from '../src/local/developable/geometry';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const load=()=>proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-octopus-crossing.json','utf8')));
const quarters=['dorsal-left','dorsal-right','ventral-left','ventral-right'] as const;
function walked(form:Appendage,edge:string) {
  const {geometry,groups}=developAppendage(form),sample=sampleGeometry(geometry);
  const [,from,to]=groups.find(([id])=>id===edge)!;
  const edges=[...sample.ranges.values()],a=edges[from].start,b=edges[to-1].end;
  return Array.from({length:b-a},(_,i)=>{
    const p=sample.points[(a+i)%sample.points.length],q=sample.points[(a+i+1)%sample.points.length];
    return Math.hypot(q.x-p.x,q.y-p.y);
  }).reduce((sum,mm)=>sum+mm,0);
}

test('four real quarter skins register a short dorsal and long ventral rail on two measured attachment banks',()=>{
  const base:Appendage={kind:'swept-appendage',mouth:70,reach:190,tipWidth:22,curlDegrees:85,shoulderMm:75,curlAtTip:true};
  const forms=quarters.map(quarter=>({...base,quarter}));
  const [dl,dr,vl,vr]=forms;
  for(const form of forms) {
    assert.equal(walked(form,'root'),35);
    assert.ok(Math.abs(walked(form,'tip')-Math.PI*11/2)<.05);
  }
  assert.ok(walked(dl,'flank')+30<walked(vl,'flank'));
  for(const [a,b] of [[dl,dr],[vl,vr]])assert.ok(Math.abs(walked(a,'flank')-walked(b,'flank'))<1e-8);
  for(const [a,b] of [[dl,vl],[dr,vr]])assert.ok(Math.abs(walked(a,'mid')-walked(b,'mid'))<1e-8);
  const centroid=walked(dl,'mid');
  assert.ok(Math.abs(centroid-(base.reach+base.tipWidth/2))<.15);
});

test('a mixed-material eight-limb upright design walks every root quarter and retains a turning opening',()=>{
  const plan=load();
  if(plan.shape.kind!=='surface')throw Error();
  for(const limb of plan.shape.limbs){limb.curlPlane='upright';limb.curl=70;}
  const spec=buildCloudSpec({version:1,proposal:plan,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}},'mm','prompt');
  const bundle=draftLocalPattern(spec);
  assert.deepEqual(exportBlockers(bundle),[]);
  assert.equal(bundle.pieces.length,42);
  const design=spec.componentDesign!;
  const shape=sewingEvidence(bundle)!.stuffedShape!;
  assert.equal(shape.limbs.length,8);
  assert.equal(shape.rings.at(-1)!.aboveBaseMm,304.8);
  for (const limb of shape.limbs) {
    assert.equal(limb.tipTangentDegreesFromOutward,70);
    assert.equal(limb.plane,'upright');
    const form=design.panels.find(p=>p.id===limb.representativePiece)!.form;
    if(form.kind!=='swept-appendage')throw Error('Expected an actual quarter');
    // Four sewn quarter-circle ends form a circumference at the tip base.
    assert.ok(Math.abs(4*walked(form,'tip')/Math.PI-limb.tipBaseRoundDiameterMm* Math.PI/2)<.15);
  }
  const attachments=design.joins.filter(j=>j.a.window?.part.endsWith('quarter'));
  assert.equal(attachments.length,32);
  for(const j of attachments){
    const piece=design.panels.find(p=>p.id===j.b.panel)!;
    assert.equal(piece.material,piece.form.kind==='swept-appendage'&&piece.form.quarter?.startsWith('ventral')?'Contrast':'Main');
  }
  const graph=bundle.constructionGraph!.sizes[0];
  assert.ok(graph.openings.length);
  for(const [i,j] of design.joins.entries()) {
    if(!j.a.window?.part.endsWith('quarter'))continue;
    const seam=graph.joins.find(seam=>seam.id==='S'+(i+1))!;
    const measure=(ref:typeof seam.a)=>measureRef(ref,bundle.pieces.find(p=>p.pieceKey===ref.piece)!);
    assert.ok(Math.abs(measure(seam.a)-measure(seam.b))<.01);
  }
  assert.ok(bundle.techPack.assemblySteps.some(step=>step.instruction.includes('bank midpoint')));
  const reopened=readProjectJson(JSON.stringify(bundle));
  assert.equal(reopened.draftSpec?.componentDesign?.panels.length,42);
  const svg=buildStandaloneSvg(reopened,{multiSize:false,showSeamAllowance:true});
  const sheet=new DOMParser().parseFromString(svg,'image/svg+xml');
  assert.ok(sheet.documentElement);
  const [,,width,height]=sheet.documentElement.getAttribute('viewBox')!.split(' ');
  assert.equal(sheet.documentElement.getAttribute('width'),width+'mm');
  assert.equal(sheet.documentElement.getAttribute('height'),height+'mm');
  for(const group of Array.from(sheet.getElementsByTagName('g'))) {
    const id=group.getAttribute('data-piece-key');
    if(!id?.startsWith('limb-'))continue;
    const panel=design.panels.find(p=>p.id===id)!;
    if(panel.form.kind!=='swept-appendage')throw Error();
    const paths=Array.from(group.getElementsByTagName('path'));
    const line=paths.find(p=>p.getAttribute('stroke-dasharray')==='3 2')!;
    const root=/^M ([^ ]+) ([^ ]+) L ([^ ]+) ([^ ]+)/.exec(line.getAttribute('d')!)!;
    const [x,y,ex,ey]=root.slice(1).map(Number);
    assert.ok(Math.abs(Math.hypot(ex-x,ey-y)-panel.form.mouth/2)<1e-5);
  }
});

test('an upright curl that would exceed the confirmed height or reach around its attachment is blocked',()=>{
  const plan=load();
  if(plan.shape.kind!=='surface')throw Error();
  plan.shape.limbs=[{...plan.shape.limbs[0],curlPlane:'upright',reach:750,curl:140}];
  assert.throws(()=>buildCloudSpec({version:1,proposal:plan,locks:{height:304.8},grounding:{observations:[],uncertainties:[]}},'mm','prompt'),/specified finished height/);
});
