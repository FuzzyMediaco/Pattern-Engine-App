import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { Vector3 } from 'three';
import type { ConstructionRef, UniversalPatternBundle } from '../src/types/pattern';
import type { ComponentPanel, Design, Endpoint } from '../src/local/developable/design';
import { draftLocalPattern } from '../src/local/construction';
import { buildIntakeSpec } from '../src/local/intake';
import { locateRef } from '../src/local/graphBuilder';
import { polyhedralAssembly } from '../src/engineering/polyhedral';

const end = (panel:string, copy:number, edge:string):Endpoint => ({panel,copy,edge});
const seam = (a:Endpoint,b:Endpoint,turningGapMm?:number): Design['joins'][number] =>
  ({a,b,orientation:'opposite',mode:'match',turningGapMm});
const rect = (id:string,width:number,height:number,quantity=1):ComponentPanel =>
  ({id,label:id,quantity,material:'Main',form:{kind:'panel',width,height,corner:0}});
function outline(id:string, points:number[][],quantity=1):ComponentPanel {
  const [start,...rest] = points.map(([x,y]) => ({x,y}));
  return {id,label:id,quantity,material:'Contrast',form:{kind:'outline',geometry:{version:1,start,
    edges:[...rest,start].map((to,i) => ({kind:'line',to,id:'e'+i}))}}};
}
function draft(design:Design) {
  const p = draftLocalPattern({...buildIntakeSpec('components','component design','mm'),
    objectName:'Geometry study',componentDesign:design,seamAllowanceMm:5});
  assert.ok(p.validation.passed,p.validation.blockers?.join('\n'));
  return p;
}

function shell() {
  const edges=['top','right','bottom','left'];
  const joins = edges.flatMap((edge,i) => [
    seam(end('caps',0,edge),end('side',i,'top')),
    seam(end('side',i,'left'),end('side',(i+1)%4,'right')),
    seam(end('caps',1,edges[3-i]),end('side',i,'bottom'),i===3?70:undefined),
  ]);
  return draft({version:1,panels:[rect('side',140,95,4),rect('caps',140,140,2)],joins,finishes:[]});
}

function prism(points:number[][],height:number) {
  const design:Design = {version:1,panels:[outline('polygon',points)],joins:[],finishes:[]};
  for (const [i,a] of points.entries()) {
    const next=(i+1)%points.length, b=points[next], id='plane'+i;
    design.panels.push(rect(id,Math.hypot(a[0]-b[0],a[1]-b[1]),height));
    design.joins.push(seam(end('polygon',0,'e'+i),end(id,0,'top')),
      seam(end(id,0,'left'),end('plane'+next,0,'right')));
    design.finishes.push({edge:end(id,0,'bottom'),treatment:'hem',allowanceMm:8});
  }
  return draft(design);
}

function mesh(p:UniversalPatternBundle,unit=.002) {
  const vertices = new Map<string,Vector3[]>();
  let volume=0;
  for(const piece of p.pieces) {
    const s = polyhedralAssembly(p,piece,unit);
    assert.ok(s?.copies,piece.name+' was not assembled');
    assert.ok(!s.schematic && !s.technical);
    assert.equal(s.instances.length,piece.cutQty);
    assert.equal(s.copies.length,piece.cutQty);
    for(const [copy,{geometry:g,seamLineGeometry:line}] of s.copies.entries()) {
      const xyz = g.getAttribute('position'), paper = g.getAttribute('stitchMm');
      assert.equal(g.userData.copy,copy);
      assert.equal(xyz.count,piece.verticesMm.length);
      assert.equal(line.getAttribute('position').count,xyz.count+1);
      const points=piece.verticesMm.map(({x,y},i) => {
        assert.ok(Math.hypot(paper.getX(i)-x,paper.getY(i)-y)<.0001);
        assert.ok([...new Vector3().fromBufferAttribute(g.getAttribute('normal'),i)].every(Number.isFinite));
        return new Vector3().fromBufferAttribute(xyz,i).divideScalar(unit);
      });
      // Verify all diagonals too. Stretching a face to hit the endpoints would fail here.
      for(const [i,a] of points.entries()) for(const [j,b] of points.entries()) {
        const u=piece.verticesMm[i], v=piece.verticesMm[j];
        assert.ok(Math.abs(a.distanceTo(b)-Math.hypot(u.x-v.x,u.y-v.y))<.001);
      }
      vertices.set(piece.pieceKey+':'+copy,points);
      const triangles = g.index!.array;
      for(let i=0; i<triangles.length; i+=3) {
        const [a,b,c]=[points[triangles[i]],points[triangles[i+1]],points[triangles[i+2]]];
        volume+=a.dot(b.clone().cross(c))/6;
      }
      line.dispose();
      g.dispose();
    }
  }
  const sample = (ref:ConstructionRef,t:number) => {
    const piece=p.pieces.find(q=>q.pieceKey===ref.piece)!;
    const {index}=locateRef(ref,piece,t), j=Math.floor(index);
    const row=vertices.get(ref.piece+':'+ref.copy)!;
    return row[j%row.length].clone().lerp(row[(j+1)%row.length],index-j);
  };
  for(const j of p.constructionGraph!.sizes[0].joins) for(const t of [0,.2,.5,.8,1]) {
    const a=sample(j.a,t), b=sample(j.b,j.orientation==='opposite'?1-t:t);
    assert.ok(a.distanceTo(b)<.001,j.id+' misses at '+t);
  }
  return {vertices,volume};
}

test('closed rigid shell registers all copies and the fractional turning seam without altering the paper',()=>{
  const p=shell(), before=JSON.stringify(p);
  assert.equal(p.constructionGraph!.sizes[0].openings.length,1);
  const result=mesh(p);
  assert.ok(Math.abs(result.volume-140*140*95)<1);
  assert.equal(result.vertices.size,6);
  assert.equal(JSON.stringify(p),before);
  assert.ok(Math.abs(mesh(p,.005).volume-result.volume)<1);
});

test('unequal polygon sides close on their own dihedrals with an explicit, unsewn top',()=>{
  const points=[[0,0],[124,0],[162,86],[84,129],[0,92]];
  const p=prism(points,199);
  p.pieces.reverse();
  p.constructionGraph!.sizes[0].joins.reverse();
  const {vertices}=mesh(p);
  const rim=points.map((_,i)=>vertices.get('plane'+i+':0')![2]);
  assert.ok(rim.every(p=>Math.abs(p.y-199/2)<.001));
  for(const [i,a] of rim.entries()) for(const [j,b] of rim.entries())
    assert.ok(Math.abs(a.distanceTo(b)-Math.hypot(points[i][0]-points[j][0],points[i][1]-points[j][1]))<.001);
});

test('oblique triangular folds close around vertices of valence four',()=>{
  const side=120;
  const tile=outline('leaf',[[0,0],[side,0],[side/2,side*Math.sqrt(3)/2]],8);
  const joins=Array.from({length:4},(_,i)=>{
    const next=(i+1)%4;
    return [seam(end('leaf',i,'e0'),end('leaf',i+4,'e0'),i===3?55:undefined),
      seam(end('leaf',i,'e1'),end('leaf',next,'e2')),
      seam(end('leaf',i+4,'e2'),end('leaf',next+4,'e1'))];
  }).flat();
  const {volume}=mesh(draft({version:1,panels:[tile],joins,finishes:[]}));
  assert.ok(Math.abs(volume-Math.SQRT2*side**3/3)<1);
});

test('a four-hinge tube can shear and has no rigid pose even with equal edge walks',()=>{
  const ids=[0,1,2,3], ref=(copy:number,edge:string)=>end('link',copy,edge);
  const p=draft({version:1,panels:[rect('link',112,85,4)],
    joins:ids.map(i=>seam(ref(i,'right'),ref((i+1)%4,'left'))),
    finishes:ids.flatMap(i=>['top','bottom'].map(e=>({edge:ref(i,e),treatment:'finish' as const})))});
  assert.equal(polyhedralAssembly(p,p.pieces[0],1),undefined);
});

test('partial registrations, contradictory joins, layers and hardware cannot use a prior solved pose',()=>{
  const original=shell();
  for(const change of [
    (p:UniversalPatternBundle)=>{p.constructionGraph!.sizes[0].joins.pop();},
    (p:UniversalPatternBundle)=>{p.constructionGraph!.sizes[0].joins[0].orientation='same';},
    (p:UniversalPatternBundle)=>{p.constructionGraph!.sizes[0].joins[0].mechanics='ease';},
    (p:UniversalPatternBundle)=>{p.constructionGraph!.sizes[0].joins[0].overlay='both';},
    (p:UniversalPatternBundle)=>{p.constructionGraph!.sizes[0].joins[0].a.copy=9;},
    (p:UniversalPatternBundle)=>{p.pieces[0].verticesMm[1].x+=4;},
    (p:UniversalPatternBundle)=>{p.pieces[0].grainlineEnd.y=Number.NaN;},
    (p:UniversalPatternBundle)=>{p.pieces[1].fabricZone='Lining';},
    (p:UniversalPatternBundle)=>{p.draftSpec!.componentDesign!.joins[0].zipperMm=120;},
    (p:UniversalPatternBundle)=>{p.techPack.notions.push({item:'Snap',spec:'Metal',quantity:'1'});},
    (p:UniversalPatternBundle)=>{p.validation.passed=false;},
  ]) {
    const p=structuredClone(original);
    assert.ok(polyhedralAssembly(p,p.pieces[0],1));
    change(p);
    for(const piece of p.pieces)assert.equal(polyhedralAssembly(p,piece,1),undefined);
  }
});

test('a flat three-sector disk cannot acquire a sewn 3D pose from its labels',()=>{
  const side=130;
  const wedge=outline('segment',[[0,0],[side,0],[-side/2,side*Math.sqrt(3)/2]],3);
  const p=draft({version:1,panels:[wedge],
    joins:[0,1,2].map(i=>seam(end('segment',i,'e2'),end('segment',(i+1)%3,'e0'))),
    finishes:[0,1,2].map(i=>({edge:end('segment',i,'e1'),treatment:'finish'}))});
  assert.equal(polyhedralAssembly(p,p.pieces[0],1),undefined);
});

test('a missing seam cannot masquerade as an assembled corner between coincident unjoined hems',()=>{
  const p=shell(), graph=p.constructionGraph!.sizes[0],design=p.draftSpec!.componentDesign!;
  const removed=graph.joins.shift()!;
  const author=design.joins.shift()!;
  for(const edge of [author.a,author.b])design.finishes.push({edge,treatment:'finish'});
  for(const ref of [removed.a,removed.b])graph.finishes.push({ref,kind:'finish',step:'Finish',label:'Free'});
  assert.equal(polyhedralAssembly(p,p.pieces[0],1),undefined);
});

test('compiled drawing uses the same physical copies with an oblique open boundary',async()=>{
  const {compileProgram}=await import('../src/engineering/program');
  const design=compileProgram({method:'program',panels:[
    {id:'abc',form:'path',points:[[0,0],[160,0],[40,100]]},
    {id:'first',form:'rect',size:[160,82]},
    {id:'second',form:'rect',size:['walk(abc.e2)',82]},
    {id:'last',form:'rect',size:['walk(abc.e3)',82]},
  ],joins:[
    {a:'abc.e1',b:'first.top'},{a:'abc.e2',b:'second.top'},{a:'abc.e3',b:'last.top'},
    {a:'first.left',b:'second.right'},{a:'second.left',b:'last.right'},{a:'last.left',b:'first.right'},
  ],finishes:['first','second','last'].map(id=>({edge:id+'.bottom',how:'open' as const}))},
  {width:160,height:100,depth:82},5);
  const p=draft(design);
  assert.equal(mesh(p).vertices.size,4);
  p.draftSpec!.componentDesign!.joins[0].a.edge='e3';
  assert.equal(polyhedralAssembly(p,p.pieces[0],1),undefined);
});
