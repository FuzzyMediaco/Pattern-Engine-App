import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {cordPaths} from '../src/engineering/cordPath';
import type {Design,Endpoint} from '../src/local/developable/design';
import type {ProgramTool} from '../src/engineering/programSchema';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';

function ring(count=3,w=110,h=80):Design{
  const side=(copy:number,edge:string):Endpoint=>({panel:'wall',copy,edge});
  return {version:1,panels:[{id:'wall',label:'Cloth',quantity:count,material:'Main',
    form:{kind:'panel',width:w,height:h,corner:0}}],
    joins:Array.from({length:count},(_,i)=>({
      a:side(i,'right'),b:side((i+1)%count,'left'),mode:'match',orientation:'opposite'})),
    finishes:Array.from({length:count},(_,i)=>[side(i,'top'),side(i,'bottom')]).flat()
      .map(edge=>({edge,treatment:'bind',allowanceMm:0}))};
}

test('the rim walk follows actual copies and the direction of each side seam',()=>{
  const d=ring();
  d.finishes.reverse();
  d.joins.reverse();
  const before=structuredClone(d);
  const loops=cordPaths(d);
  assert.deepEqual(loops.map(t=>t.mm),[330,330]);
  assert.deepEqual(loops[0].legs.map(l=>l.copy),[0,1,2]);
  assert.deepEqual(loops[1].legs.map(l=>l.copy),[0,2,1]);
  assert.ok(loops.every(t=>t.legs.every(l=>l.mm===110&&!l.reverse)));
  assert.deepEqual(d,before);
  const self=cordPaths(ring(1));
  assert.deepEqual(self.map(t=>[t.mm,t.legs.length]),[[110,1],[110,1]]);
});

test('same-direction joins invert the second cut, one conflicting join would twist the path',()=>{
  const d=ring(2);
  d.panels[0].mirror=true;
  for(const j of d.joins)j.orientation='same';
  d.joins[0].b.edge='right';
  d.joins[1].a.edge='left';
  const loops=cordPaths(d);
  assert.equal(loops.length,2);
  for(const t of loops)assert.deepEqual(t.legs.map(l=>l.reverse),[false,true]);
  d.joins[0].orientation='opposite';
  assert.deepEqual(cordPaths(d),[]);
  const moebius=ring(1);
  moebius.joins[0].orientation='same';
  assert.deepEqual(cordPaths(moebius),[]);
});

test('irregular sloping panels produce independent measured circuits, including after save and reopen',()=>{
  const panels:ProgramTool['panels']=[168,114,199,140].map((width,i)=>({
    form:'path',id:'part'+i,points:[[16,0],[16+width,0],[32+width,145],[0,145]],
  }));
  const tool:ProgramTool={method:'program',panels,
    joins:panels.map((p,i)=>({a:p.id+'.e2',b:panels[(i+1)%panels.length].id+'.e4'})),
    finishes:panels.flatMap(p=>['e1','e3'].map(e=>({edge:p.id+'.'+e,how:'bind' as const})))};
  const p=draftLocalPattern(programSpec({width:243,height:145,depth:55,title:'Open tapered shell',
    material:'canvas',color:'#443311',tool},'mm','prompt',6));
  assert.ok(p.validation.passed);
  const paths=cordPaths(readProjectJson(JSON.stringify(p)).draftSpec!.componentDesign!);
  assert.deepEqual(paths.map(t=>t.mm),[621,749]);
  assert.deepEqual(paths[0].legs.map(l=>l.mm),[168,114,199,140]);
  assert.deepEqual(paths[1].legs.map(l=>l.mm),[200,172,231,146]);
});

function sheet(xy:number[][]):Design{
  const d=ring(1);
  const points=xy.map(([x,y])=>({x,y}));
  d.panels[0].form={kind:'outline',geometry:{version:1,start:points[0],
    edges:points.map((_,i)=>({kind:'line',id:'e'+i,to:points[(i+1)%points.length]}))}};
  const edge=(i:number,thru?:number)=>({panel:'wall',copy:0,edge:'e'+i,...(thru==null?{}:{through:'e'+thru})});
  d.joins=[{a:edge(1),b:edge(points.length-1),mode:'match',orientation:'opposite'}];
  d.finishes=[edge(0),edge(2,points.length-2)].map(e=>({edge:e,treatment:'bind',allowanceMm:0}));
  return d;
}
test('rotated and subdivided edges are walked at their actual lengths, including a grouped seam',()=>{
  const rotated=sheet([[0,0],[90,120],[10,180],[-80,60]]);
  assert.deepEqual(cordPaths(rotated).map(t=>t.mm),[150,150]);
  const split=sheet([[0,0],[170,0],[170,60],[170,100],[70,100],[0,100]]);
  split.joins[0].a.through='e2';
  split.finishes[1].edge.edge='e3';
  const paths=cordPaths(split);
  assert.deepEqual(paths.map(t=>t.mm),[170,170]);
  assert.deepEqual(paths[1].legs.map(l=>l.mm),[100,70]);
});

test('a displacement near the middle of the casing blocks the whole run despite clear endpoints',()=>{
  const notch=sheet([[0,0],[320,0],[320,120],[146,120],[146,19],[100,19],[100,120],[0,120]]);
  assert.ok(!cordPaths(notch).some(t=>t.legs.some(l=>l.edge==='e0')));
  assert.deepEqual(cordPaths(ring(1,49.9,80)),[]);
  assert.deepEqual(cordPaths(ring(1,75,21.99)),[]);
  assert.deepEqual(cordPaths(ring(1,50,22)).map(t=>t.mm),[50,50]);
});

test('a curved free edge, hem or interrupted binding invalidates only its own circuit',()=>{
  const d=sheet([[0,0],[150,0],[150,120],[0,120]]);
  if(d.panels[0].form.kind!=='outline')throw Error();
  d.panels[0].form.geometry.edges[0]={id:'e0',kind:'quadratic',control:{x:75,y:30},to:{x:150,y:0}};
  assert.deepEqual(cordPaths(d).map(t=>t.legs.map(l=>l.edge)),[['e2']]);
  const tube=ring();
  tube.finishes[0].treatment='hem';
  assert.equal(cordPaths(tube).length,1);
  tube.finishes[1].allowanceMm=6;
  assert.deepEqual(cordPaths(tube),[]);
});

test('an incomplete, mismatched, overlaid or disconnected seam network supplies no cord length',()=>{
  for(const mutate of [
    (d:Design)=>{d.joins.pop();},(d:Design)=>{d.finishes.pop();},
    (d:Design)=>{d.finishes.push(d.finishes[0]);},
    (d:Design)=>{d.joins[0].a.copy=99;},(d:Design)=>{d.joins[0].a.edge='missing';},
    (d:Design)=>{d.joins[0].a.walk={from:0,to:.8};},
    (d:Design)=>{d.joins[0].mode='gather';},
    (d:Design)=>{d.joins[0].zipperMm=120;},
    (d:Design)=>{d.joins[0].overlay=true;},
    (d:Design)=>{d.joins.forEach((j,i)=>j.b.copy=i);},
    (d:Design)=>{d.joins[0].b.edge='top';d.finishes[2].edge.edge='left';},
    (d:Design)=>{d.fill='loose-fiber';},
  ]){
    const d=ring();
    mutate(d);
    assert.deepEqual(cordPaths(d),[]);
  }
});
