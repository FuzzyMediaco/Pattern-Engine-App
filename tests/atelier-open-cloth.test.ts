import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import type {ProgramTool} from '../src/engineering/programSchema';
import {programSpec} from '../src/engineering/workspace';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {mountedHardware} from '../src/engineering/mountedHardware';
import {draftLocalPattern} from '../src/local/construction';
import {traceRef} from '../src/local/graphBuilder';
import {assemblyStatus,buildAssemblyPiece,renderAssemblyReview} from '../src/utils/assemblyPreview';
import type {UniversalPatternBundle as Pattern} from '../src/types/pattern';

function draft(program:Omit<ProgramTool,'method'>){
  const pattern=draftLocalPattern(programSpec({title:'Cloth study',width:200,height:165,depth:80,
    material:'cotton',color:'#245e78',tool:{method:'program',...program}},'mm','prompt',6));
  assert.ok(pattern.validation.passed,pattern.validation.blockers?.join(', '));
  return pattern;
}
function network(drop:number){
  const cut=(id:string,dy:number):ProgramTool['panels'][number]=>({
    id,form:'path',copies:2,start:[73,0],path:[
      {op:'cubic',id:'a',control1:[146*.83,0],control2:[146,163*.47],to:[146,163]},
      {op:'quadratic',id:'b',control:[73,163+2*dy],to:[0,163]},
      {op:'cubic',id:'c',control1:[0,163*.47],control2:[146*.17,0],to:[73,0]},
    ],
  });
  return draft({panels:[cut('c',drop),{...cut('d',-drop),material:'Contrast'}],joins:[
    {a:'c.1.a',b:'d.1.c'},{a:'d.1.a',b:'c.2.c'},{a:'c.2.a',b:'d.2.c'},{a:'d.2.a',b:'c.1.c'}],
    finishes:[{edge:'c.*.b',how:'hem',allowance:8},{edge:'d.*.b',how:'hem',allowance:8}]});
}

function audit(p:Pattern,rims:number){
  const before=JSON.stringify(p),status=assemblyStatus(p),solved=placement(p).open;
  assert.equal(status.kind,'sewn',status.reason);
  assert.ok(solved);
  const {metrics,panels,rest,draped}=solved;
  assert.equal(status.cloth?.rims,rims);
  assert.equal(status.pressure,undefined);
  assert.equal(metrics.pressure,false);
  assert.equal(metrics.intersections,0);
  assert.ok(metrics.rmsStrain<.06&&metrics.maxStrain<.5);
  assert.equal(panels.length,p.pieces.reduce((s,q)=>s+q.cutQty,0));
  const physical=panels.flatMap(s=>s.triangles.map(i=>3*s.particles[i]));
  assert.notDeepEqual(rest,draped);
  for(const pose of [rest,draped]){
    assert.ok(pose.every(Number.isFinite));
    assert.equal(surfaceContact(pose,physical).intersections(),0);
  }
  // A joined rim has two references to the same degrees of freedom.
  // A hem has exactly one, even at the junction of multiple copies.
  const incidences=new Map<string,number>(),boundary=new Set<string>();
  for(const panel of panels){
    const cut=p.pieces.find(q=>q.pieceKey===panel.piece)!;
    for(const [i,j] of panel.outline.slice(0,-1).entries()){
      const a=panel.particles[j],b=panel.particles[panel.outline[i+1]];
      const id=Math.min(a,b)+':'+Math.max(a,b);
      if(panel.free.includes(i))boundary.add(id);
      incidences.set(id,1+(incidences.get(id)??0));
    }
    const marks=cut.constructionMarks?.filter(m=>m.kind==='notch'&&m.copy===panel.copy)??[];
    const ends=p.constructionGraph!.sizes[0].joins.flatMap(j=>[j.a,j.b])
      .filter(ref=>ref.piece===panel.piece&&ref.copy===panel.copy)
      .flatMap(ref=>{const path=traceRef(ref,cut);return [path[0],path.at(-1)!];});
    for(const point of [...ends,...marks.map(m=>m.points[0])]){
      assert.ok(panel.outline.some(i=>Math.hypot(panel.paper[i].x-point.x,panel.paper[i].y-point.y)<.001));
    }
  }
  for(const [id,n] of incidences)assert.equal(n,boundary.has(id)?1:2);
  for(const piece of p.pieces){
    const view=buildAssemblyPiece(p,piece,1);
    assert.ok(!view.schematic&&!view.technical);
    assert.equal(view.copies?.length,piece.cutQty);
    for(const [copy,{geometry,seamLineGeometry}] of view.copies!.entries()){
      const panel=panels.find(q=>q.piece===piece.pieceKey&&q.copy===copy)!;
      assert.deepEqual(geometry.userData.freeEdges,panel.free);
      const paper=geometry.getAttribute('stitchMm'),position=geometry.getAttribute('position');
      for(const [i,id] of panel.particles.entries()){
        assert.equal(position.getZ(i),draped[3*id+2]);
        assert.ok(Math.abs(paper.getY(i)-panel.paper[i].y)<.001);
      }
      geometry.dispose();seamLineGeometry.dispose();
    }
  }
  assert.equal(JSON.stringify(p),before);
  return solved;
}

test('alternating curved hems and copied cuts form one open, unpressurized cloth disk',()=>{
  const p=network(11),pose=audit(p,1);
  assert.deepEqual(placement(JSON.parse(JSON.stringify(p))).open?.draped,pose.draped);
});

test('same-direction mirrored cloth at a corner keeps the unstitched side open',()=>{
  audit(draft({panels:[{id:'a',form:'rect',copies:2,mirror:true,size:[170,155]}],
    joins:['left','bottom','right'].map(e=>({a:'a.1.'+e,b:'a.2.'+e,orientation:'same'})),
    finishes:[{edge:'a.*.top',how:'hem',allowance:10}]}),1);
});

test('a horizontal annular join and an underconstrained five-way apex can settle without a rigid template',()=>{
  audit(draft({panels:[{id:'a',form:'rect',copies:4,size:[107,132]}],
    joins:[{a:'a.*.bottom',b:'a.next.top'}],
    finishes:[{edge:'a.*.left',how:'hem',allowance:8},{edge:'a.*.right',how:'open'}]}),2);
  audit(draft({panels:[{id:'p',copies:5,form:'path',points:[[60,0],[120,150],[0,150]]}],
    joins:[{a:'p.*.e1',b:'p.next.e3'}],finishes:[{edge:'p.*.e2',how:'open'}]}),1);
});

test('several independent apertures stay unjoined on one continuous mesh',()=>{
  const edges=Array.from({length:8},(_,i)=>'e'+(i+1));
  const open=['e2','e4','e7'];
  audit(draft({panels:[{id:'a',form:'path',copies:2,mirror:true,
    points:[[0,0],[30,0],[60,0],[90,0],[120,0],[150,0],[150,130],[0,130]]}],
    joins:edges.filter(id=>!open.includes(id)).map(id=>({a:'a.1.'+id,b:'a.2.'+id,orientation:'same'})),
    finishes:[{edge:'a.*.e2',how:'open'},{edge:'a.*.e4',how:'open'},{edge:'a.*.e7',how:'hem',allowance:10}]}),3);
});

test('sewn appearance is withheld on planar, incomplete, twisted or excessively strained surfaces',()=>{
  const flat=draft({panels:[{id:'a',form:'rect',size:[115,94]},{id:'b',form:'rect',size:[115,180]}],
    joins:[{a:'a.bottom',b:'b.top'}],finishes:[
      ...['top','right','left'].map(e=>({edge:'a.'+e,how:'finish' as const})),
      ...['bottom','right','left'].map(e=>({edge:'b.'+e,how:'finish' as const}))]});
  assert.equal(placement(flat).open,undefined);
  assert.equal(assemblyStatus(flat).kind,'technical');
  const source=network(11);
  for(const change of [
    (p:Pattern)=>{p.constructionGraph!.sizes[0].finishes.pop();},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins.pop();},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins[0].orientation='same';
      p.draftSpec!.componentDesign!.joins[0].orientation='same';},
    (p:Pattern)=>{
      // Two disconnected pairs with every edge still registered once.
      const graph=p.constructionGraph!.sizes[0].joins,design=p.draftSpec!.componentDesign!.joins;
      for(const i of [1,3])graph[i].b.copy=design[i].b.copy=1-graph[i].b.copy;
    },
    (p:Pattern)=>{p.pieces[0].verticesMm[1].x+=3;},
    (p:Pattern)=>{p.pieces[0].grainlineEnd.y=NaN;},
    (p:Pattern)=>{p.constructionGraph!.sizes[0].joins[0].mechanics='ease';},
    (p:Pattern)=>{p.draftSpec!.componentDesign!.joins[0].overlay=true;},
  ]){
    const p=structuredClone(source);
    change(p);
    assert.equal(placement(p).open,undefined);
    assert.notEqual(assemblyStatus(p).kind,'sewn');
  }
  const stressed=network(33);
  assert.equal(assemblyStatus(stressed).kind,'unavailable');
  assert.equal(assemblyStatus(stressed).failure,'solver');
  assert.equal(renderAssemblyReview(stressed),undefined);
});

function wavedRing(pieces:number){
  const width=492/pieces;
  const panel:ProgramTool['panels'][number]={
    id:'p',form:'path',copies:pieces,start:[0,0],path:[
      {op:'line',id:'rim',to:[width,0]},
      {op:'line',id:'east',to:[width,60]},
      {op:'cubic',id:'drop',control1:[width*.75,60],control2:[width*.75,157],to:[width*.5,157]},
      {op:'cubic',id:'lift',control1:[width*.25,157],control2:[width*.25,60],to:[0,60]},
      {op:'line',id:'west',to:[0,0]}
    ]
  };
  return draft({panels:[panel],joins:Array.from({length:pieces},(_,i)=>({
    a:'p.'+(i+1)+'.east',b:'p.'+((i+1)%pieces+1)+'.west',orientation:'opposite' as const
  })),finishes:['rim','drop','lift'].map(edge=>({edge:'p.*.'+edge,how:'open' as const}))});
}

test('a translated seam retains a deep curved free edge, including across panel copies',()=>{
  for(const n of [1,2,3]){
    const garment=wavedRing(n);
    audit(garment,2);
    const {rest,metrics}=placement(garment).open!;
    const heights=Array.from(rest).filter((_,i)=>i%3===1);
    assert.ok(Math.max(...heights)-Math.min(...heights)>140);
    assert.ok(metrics.rmsStrain<.035);
  }
});

test('opposing cuts with different scallops keep all four free openings',()=>{
  const cut=(id:string,scoop:number):ProgramTool['panels'][number]=>({
    id,form:'path',start:[0,0],path:[
      {op:'line',id:'tab1',to:[36,0]},
      {op:'quadratic',id:'scoop',control:[90,scoop],to:[144,0]},
      {op:'line',id:'tab2',to:[180,0]},
      {op:'line',id:'gap1',to:[216,80]},
      {op:'quadratic',id:'seam1',control:[194,135],to:[236,270]},
      {op:'line',id:'base',to:[-56,270]},
      {op:'quadratic',id:'seam2',control:[-14,135],to:[-36,80]},
      {op:'line',id:'gap2',to:[0,0]},
    ]});
  const p=draft({panels:[cut('f',76),cut('b',27)],joins:[
      {a:'f.tab1',b:'b.tab2'},{a:'f.tab2',b:'b.tab1'},
      {a:'f.seam1',b:'b.seam2'},{a:'f.seam2',b:'b.seam1'}],
    finishes:['f','b'].flatMap(id=>['scoop','gap1','gap2','base'].map(e=>({edge:id+'.'+e,how:'open' as const})))});
  const pose=audit(p,4);
  const panel=pose.panels[0];
  const upper=panel.paper.findIndex(p=>p.y<.01);
  const lower=panel.paper.findIndex(p=>p.y>269.99);
  assert.ok(upper>=0&&lower>=0);
  assert.ok(pose.draped[3*panel.particles[upper]+1]>pose.draped[3*panel.particles[lower]+1]);
  assert.ok(pose.metrics.rmsStrain<.035);
  assert.equal(pose.metrics.seamGapMm,0);
});

test('independent curved faces share four seam rails while hanging from their upper stations',()=>{
  const p=draft({panels:[
    {id:'a',form:'path',points:[[0,0],[115,0],[140,100,250,160],[250,680],[-85,680],[-55,260]]},
    {id:'c',form:'path',points:[[0,0],[115,0],[170,260],[200,680],[-135,680],[-135,160],[-20,100,0,0]]},
    {id:'b',form:'path',points:[[0,0],[115,0],[160,50,340,50,385,0],[500,0],[555,260],[585,680],[-85,680],[-55,260]]},
  ],joins:[
    {a:'b.e1',b:'c.e1'},{a:'b.e3',b:'a.e1'},{a:'b.e7',b:'c.e3'},{a:'b.e5',b:'a.e5'}],
    finishes:['a.e2:e4','a.e6','c.e2','c.e4:e6','b.e2','b.e4','b.e6','b.e8'].map(edge=>({edge,how:'bind'}))});
  const s=audit(p,3);
  assert.ok(s.metrics.rmsStrain<.02);
  const [one,two]=s.panels;
  // The two straight centre edges meet in the paper development. They
  // have no seam and must be free to hang separately.
  assert.ok(one.particles.every(id=>!two.particles.includes(id)));
  const hem=[one,two].flatMap(q=>q.paper.flatMap((p,i)=>p.y>679?[q.particles[i]]:[]));
  assert.ok(hem.some(i=>Math.abs(s.rest[3*i+1]-s.draped[3*i+1])>.01));
});

test('split straight rails on a custom curved sector keep the closed zipper and both end marks',()=>{
  const p=draft({
    panels:[{id:'strip',form:'tube',size:[256,96,192],transforms:[
      {op:'split',edge:'seamStart',at:50,ids:['stubA','longA']},
      {op:'split',edge:'seamEnd',at:158,ids:['longB','stubB']}]},
      {id:'upper',form:'tube',size:[96,76,98]}],
    joins:[{a:'strip.longA',b:'strip.longB',zip:158},{a:'strip.stubA',b:'strip.stubB'},
      {a:'upper.seamStart',b:'upper.seamEnd'},{a:'strip.small',b:'upper.large'}],
    finishes:[{edge:'strip.large',how:'hem',allowance:8},{edge:'upper.small',how:'bind'}]});
  assert.equal(p.draftSpec!.componentDesign!.panels[0].form.kind,'outline');
  const {panels:[panel],rest,draped}=audit(p,2);
  const [rail]=panel.zippers!;
  assert.equal(rail.mm,158);
  for(const x of [rest,draped]){
    let total=0;
    for(let i=1;i<rail.stations.length;i++){
      const a=3*panel.particles[rail.stations[i-1]],b=3*panel.particles[rail.stations[i]];
      total+=Math.hypot(x[a]-x[b],x[a+1]-x[b+1],x[a+2]-x[b+2]);
    }
    assert.ok(Math.abs(total-158)<1.5);
  }
  const {geometry,seamLineGeometry}=buildAssemblyPiece(p,p.pieces[0],1);
  const parts=mountedHardware(geometry,1);
  assert.equal(parts.length,3);
  assert.equal(parts[0].geometry.userData.seam,rail.seam);
  for(const {geometry:g} of parts){
    assert.ok(g.getAttribute('position').array.every(Number.isFinite));
    g.dispose();
  }
  geometry.dispose();seamLineGeometry.dispose();
  const altered=structuredClone(p);
  altered.draftSpec!.componentDesign!.joins[0].zipperMm=171;
  assert.equal(placement(altered).open,undefined);
  p.pieces[0].constructionMarks=p.pieces[0].constructionMarks!.filter(m=>m.label!==rail.seam+' A');
  assert.equal(placement(p).open,undefined);
});

test('hem and casing allowances without take-up preserve the joined hanging sheet',()=>{
  const p=draft({panels:[
    {id:'a',form:'rect',size:[250,120],shape:{op:'casing',edge:'top',amount:18}},
    {id:'b',form:'rect',size:[250,190],shape:{op:'hem',edge:'bottom',amount:15}}],
    joins:[{a:'a.bottom',b:'b.top'}],finishes:[
      {edge:'a.top',how:'hem',allowance:18},{edge:'b.bottom',how:'hem',allowance:15},
      ...['a.left','a.right','b.left','b.right'].map(edge=>({edge,how:'bind' as const}))]});
  audit(p,1);
  p.draftSpec!.componentDesign!.drafting!.shaping![0].takeUpMm=1;
  assert.equal(placement(p).open,undefined);
});

test('a padded developed cut keeps one separate ply across a self seam',()=>{
  const p=draft({panels:[{id:'a',form:'tube',size:[205,165,280]}],
    joins:[{a:'a.seamStart',b:'a.seamEnd'}],
    finishes:[{edge:'a.large',how:'bind'},{edge:'a.small',how:'bind'}],
    features:[{kind:'padding',panel:'a'}]});
  const {open,layers}=placement(p);
  assert.equal(assemblyStatus(p).kind,'sewn');
  assert.ok(open&&layers&&layers.copies===1&&layers.layerPenetrationMm<=.015);
  assert.equal(open.panels.length,2);
  assert.deepEqual(open.panels[0].paper,open.panels[1].paper);
  assert.ok(open.panels[0].particles.every(i=>!open.panels[1].particles.includes(i)));
});
