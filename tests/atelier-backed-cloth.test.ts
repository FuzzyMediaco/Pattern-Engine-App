import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import type {ProgramTool} from '../src/engineering/programSchema';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import type {RegisteredPanel} from '../src/engineering/placementClosed';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {assemblyStatus,buildAssemblyPiece} from '../src/utils/assemblyPreview';

function draft(program:Omit<ProgramTool,'method'>){
  const p=draftLocalPattern(programSpec({title:'Stack study',width:225,height:275,depth:70,
    material:'cotton',color:'#914754',tool:{method:'program',...program}},'mm','prompt',6));
  assert.ok(p.validation.passed,p.validation.blockers?.join(', '));
  return p;
}
const lining={kind:'lining',fabric:'silk'} as const;
function strip(n:number,mode:'manual'|'padding'|'interfacing'='interfacing'){
  const w=492/n;
  const cut:ProgramTool['panels'][number]={id:'p',form:'path',copies:n,start:[0,0],path:[
    {op:'line',id:'rim',to:[w,0]},
    {op:'line',id:'east',to:[w,60]},
    {op:'cubic',id:'drop',control1:[w*.75,60],control2:[w*.75,157],to:[w*.5,157]},
    {op:'cubic',id:'lift',control1:[w*.25,157],control2:[w*.25,60],to:[0,60]},
    {op:'line',id:'west',to:[0,0]},
  ]};
  const joins=[{a:'p.*.east',b:'p.next.west'}];
  const finishes=['rim','drop','lift'].map(edge=>({edge:'p.*.'+edge,how:'open' as const}));
  if(mode==='manual')return draft({panels:[cut,{...cut,id:'q',material:'Lining'}],
    joins:[{a:'q.*.all',b:'p.*.all',kind:'overlay'},...joins],finishes});
  return draft({panels:[cut],joins,finishes,features:[
    mode==='padding'?{kind:'padding',thicknessMm:4}:{kind:'interfacing',thicknessMm:.55},lining]});
}

function audit(p:Pattern,expected:number,closed=false){
  const before=JSON.stringify(p),status=assemblyStatus(p);
  assert.equal(status.kind,'sewn',status.reason);
  const {open,cushion,layers}=placement(p),pose=open??cushion;
  assert.ok(layers&&pose);
  assert.deepEqual(status.layers,layers);
  assert.equal(layers.copies,expected);
  assert.equal(pose.metrics.pressure,closed);
  assert.equal(status.copies,pose.panels.length);
  assert.ok(layers.freeLiningParticles>0&&layers.maxLiningTravelMm>.01);
  assert.ok(layers.rmsStrain<(closed?.09:.06)&&layers.maxStrain<(closed?.8:.5));
  const final=open?.draped??cushion!.filled;
  const radii=Array(layers.particles).fill(.65/2),levels=Array(layers.particles).fill(0);
  const registered=new Map<string,number>();
  const faces=pose.panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]));
  for(const q of pose.panels){
    const layer=q.backing;
    if(!layer)continue;
    const host:RegisteredPanel=pose.panels.find(r=>r.piece===layer.host&&r.copy===layer.hostCopy)!;
    assert.deepEqual(q.paper,host.paper);
    assert.notEqual(q.paper,host.paper);
    assert.deepEqual(q.triangles,host.triangles);
    assert.ok(q.seams.every(id=>host.seams.includes(id)));
    for(const [i,id] of q.particles.entries()){
      const parent=host.particles[i];
      assert.notEqual(id,parent);
      const key:string=layer.level+':'+parent;
      if(registered.has(key))assert.equal(id,registered.get(key));
      registered.set(key,id);
      levels[id]=layer.level;radii[id]=layer.thicknessMm/2;
      if(q.outline.includes(i))for(const xyz of [pose.rest,final]){
        const gap=Math.hypot(...[0,1,2].map(a=>xyz[3*parent+a]-xyz[3*id+a]));
        assert.ok(gap>=layer.offsetMm-.015&&gap<=5*layer.offsetMm+.001);
      }
    }
  }
  for(const xyz of [pose.rest,final]){
    assert.equal(xyz.length,layers.particles*3);
    assert.ok(xyz.every(Number.isFinite));
    const contact=surfaceContact(xyz,faces);
    assert.equal(contact.intersections(),0);
    assert.ok(contact.layerPenetration(radii,levels)<=.015);
  }
  for(const piece of p.pieces){
    const view=buildAssemblyPiece(p,piece,1);
    assert.ok(!view.schematic&&!view.technical);
    assert.equal(view.copies?.length,piece.cutQty);
    for(const [copy,{geometry,seamLineGeometry}] of view.copies!.entries()){
      const q:RegisteredPanel=pose.panels.find(s=>s.piece===piece.pieceKey&&s.copy===copy)!;
      assert.deepEqual(geometry.userData.backing,q.backing);
      for(const [i,id] of q.particles.entries()){
        assert.equal(geometry.getAttribute('position').getX(i),final[3*id]);
        assert.ok(Math.abs(geometry.getAttribute('stitchMm').getY(i)-q.paper[i].y)<.001);
      }
      geometry.dispose();seamLineGeometry.dispose();
    }
  }
  assert.equal(JSON.stringify(p),before);
  return layers;
}

test('registered two-ply support and lining follow periodic cuts with seams and independently moving lining interiors',()=>{
  for(const n of [1,2]){
    const p=strip(n,n===1?'padding':'interfacing');
    assert.equal(audit(p,2*n).levels,2);
    const {open}=placement(p);
    assert.equal(open?.metrics.rims,2);
    const layer=open!.panels.find(q=>q.backing?.level===1)!.backing!;
    assert.equal(layer.thicknessMm,n===1?4:.55);
    assert.deepEqual(placement(JSON.parse(JSON.stringify(p))).open!.draped,open!.draped);
  }
});
test('all split overlay legs register on the same host and are independent of display order',()=>{
  const p=strip(3,'manual');
  p.pieces.reverse();
  assert.equal(audit(p,3).levels,1);
  assert.ok(placement(p).open!.panels.filter(q=>q.backing).every(q=>q.seams.length===5));
});
test('single-rim joined panels with a common apex retain their lining',()=>{
  const p=draft({panels:[{id:'p',copies:5,form:'path',points:[[60,0],[120,150],[0,150]]}],
    joins:[{a:'p.*.e1',b:'p.next.e3'}],finishes:[{edge:'p.*.e2',how:'open'}],features:[lining]});
  audit(p,5);
  assert.equal(placement(p).open!.metrics.rims,1);
});
test('only the closed structural shell receives pressure, and both poses clear the backing',()=>{
  const p=draft({panels:[{id:'a',form:'ellipse',copies:2,mirror:true,size:[330,220]},
    {id:'w',form:'band',profile:'a',size:[70]}],joins:[{a:'w.seamStart',b:'w.seamEnd'},
    {a:'a.1.all',b:'w.near'},{a:'a.2.all',b:'w.far',gap:70}],fill:true,features:[lining]});
  const layers=audit(p,3,true);
  assert.ok(layers.layerPenetrationMm<=.015);
  const {metrics}=placement(p).cushion!;
  assert.ok('volumeMm3' in metrics&&Number(metrics.volumeMm3)>0);
});
test('nonmatching, partial, stale and missing backing registrations never obtain a sewn pose',()=>{
  const source=strip(2);
  for(const edit of [
    (p:Pattern)=>{p.pieces[1].verticesMm[1].x+=5;},
    (p:Pattern)=>{p.pieces[1].cutQty=1;},
    (p:Pattern)=>{p.pieces[1].materialSpec='2.5 mm fusible support';},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins[0].overlay=undefined;},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins[0].orientation='opposite';},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins.shift();},
    (p:Pattern)=>{const {a}=p.constructionGraph!.sizes[0].joins[0];if(a.kind==='rim')a.end--;},
  ]){
    const p=structuredClone(source);edit(p);
    assert.equal(placement(p).layers,undefined);
    assert.equal(assemblyStatus(p).kind,'unavailable');
  }
});
test('a three-sided return too tight for the extra ply is withheld',()=>{
  const p=draft({panels:[{id:'a',form:'rect',copies:2,mirror:true,size:[170,155]}],
    joins:['left','bottom','right'].map(e=>({a:'a.1.'+e,b:'a.2.'+e,orientation:'same'})),
    finishes:[{edge:'a.*.top',how:'hem',allowance:10}],features:[lining]});
  assert.equal(assemblyStatus(p).kind,'unavailable');
  assert.match(placement(p).error??'',/fold|backing|overlap/i);
});
test('thickness checks see both interior face contact and skew edges with distant ends',()=>{
  const levels=[0,0,0,1,1,1],radii=Array(6).fill(.5);
  for(const [x,gap] of [
    [[0,0,0,100,0,0,0,100,0,20,20,.2,30,20,.2,20,35,.2],.2],
    [[-50,-.5,0,50,-.5,0,-40,1,0,-.5,-50,.25,-.5,50,.25,1,-40,.25],.25],
  ] as const){
    const c=surfaceContact(Float64Array.from(x),[0,3,6,9,12,15]);
    assert.equal(c.intersections(),0);
    assert.ok(Math.abs(c.layerPenetration(radii,levels)-(1-gap))<1e-8);
    assert.equal(c.layerPenetration(Array(6).fill(.05),levels),0);
    assert.throws(()=>c.layerPenetration([NaN,...radii.slice(1)],levels));
  }
});

test('editing a backing invalidates both the cached cloth and the viewer decision',()=>{
  const p=strip(1);
  assert.equal(assemblyStatus(p).kind,'sewn');
  const before=placement(p);
  assert.equal(placement(p),before);
  p.pieces[1].materialSpec='12 mm fusible support';
  assert.equal(assemblyStatus(p).kind,'unavailable');
  assert.equal(placement(p).open,undefined);
  p.pieces[1].materialSpec='0.55 mm fusible support';
  assert.equal(assemblyStatus(p).kind,'sewn');
  p.constructionGraph!.sizes[0].joins.shift();
  assert.equal(placement(p).layers,undefined);
  assert.equal(assemblyStatus(p).kind,'unavailable');
});

test('different backing gauges at one sewn bend retain their own thickness and shared stations',()=>{
  const p=draft({panels:[
    {id:'base',form:'rect',size:[378,180,18]},
    {id:'rim',form:'band',size:[55],profile:'base'},
    {id:'bottom',form:'rect',size:[378,180,18],material:'Lining'},
  ],joins:[{a:'rim.seamStart',b:'rim.seamEnd'},{a:'base.all',b:'rim.near'},
    {a:'bottom.all',b:'rim.far',gap:100}],fill:true,
    features:[{kind:'padding',panel:'base'},{kind:'interfacing',panel:'rim'}]});
  const {layers,cushion,error}=placement(p);
  assert.ok(layers&&cushion,error);
  assert.equal(layers.copies,2);
  assert.ok(cushion.metrics.pressure&&layers.pressureScale!>0);
  assert.ok(layers.rmsStrain<.09&&layers.maxStrain<.8&&layers.layerPenetrationMm<=.015);
  const top=cushion.panels.find(q=>q.backing?.host==='base')!;
  const rim=cushion.panels.find(q=>q.backing?.host==='rim')!;
  assert.equal(top.backing!.thicknessMm,4);
  assert.equal(rim.backing!.thicknessMm,.6);
  const shared=new Set(rim.particles);
  assert.ok(top.outline.every(i=>shared.has(top.particles[i])));
  for(const pose of [cushion.rest,cushion.filled]){
    assert.equal(surfaceContact(pose,cushion.panels.flatMap(q=>q.triangles.map(i=>3*q.particles[i]))).intersections(),0);
    for(const child of [top,rim]){
      const host=cushion.panels.find(q=>q.piece===child.backing!.host)!;
      for(const [i,id] of child.particles.entries()){
        const distance=Math.hypot(...[0,1,2].map(k=>pose[3*id+k]-pose[3*host.particles[i]+k]));
        assert.ok(distance>=child.backing!.offsetMm-.015);
      }
    }
  }
});
