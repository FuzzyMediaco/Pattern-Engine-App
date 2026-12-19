import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import type {Design,Endpoint} from '../src/local/developable/design';
import {draftLocalPattern} from '../src/local/construction';
import {buildIntakeSpec} from '../src/local/intake';
import {placement} from '../src/engineering/sewnSurface';
import {surfaceContact} from '../src/engineering/surfaceContact';
import {assemblyStatus,buildAssemblyPiece,renderAssemblyReview} from '../src/utils/assemblyPreview';

const edge=(copy:number,edge:string):Endpoint=>({panel:'sheet',copy,edge});
const join=(a:Endpoint,b:Endpoint,turningGapMm?:number):Design['joins'][number]=>
  ({a,b,orientation:'opposite',mode:'match',turningGapMm});
function draft(design:Design){
  const p=draftLocalPattern({...buildIntakeSpec('components','component design','mm'),
    objectName:'Cloth study',componentDesign:design,seamAllowanceMm:6});
  assert.ok(p.validation.passed,p.validation.blockers?.join(', '));
  return p;
}
function tetra(correct:boolean){
  const h=Math.sqrt(.75)*240;
  return draft({version:1,panels:[{id:'sheet',label:'sheet',quantity:4,material:'Main',form:{kind:'outline',
    geometry:{version:1,start:{x:0,y:h},edges:[
      {id:'a',to:{x:120,y:0},kind:'line'},
      {id:'b',to:{x:240,y:h},kind:'line'},
      {id:'c',to:{x:0,y:h},kind:'line'},
    ]}}}],joins:[0,1,2].flatMap(i=>[
      join(edge(3,['a','b','c'][i]),edge(i,'c'),i===0?70:undefined),
      join(edge(i,correct?'b':'a'),edge((i+1)%3,correct?'a':'b')),
    ]),finishes:[],fill:'loose-fiber'});
}
function curved(n:number){
  return draft({version:1,panels:[{id:'sheet',label:'sheet',quantity:n,material:'Main',form:{kind:'outline',
    geometry:{version:1,start:{x:0,y:0},edges:[
      {id:'a',to:{x:0,y:210},control1:{x:63,y:42},control2:{x:63,y:168},kind:'cubic'},
      {id:'b',to:{x:0,y:0},control1:{x:-63,y:168},control2:{x:-63,y:42},kind:'cubic'},
    ]}}}],joins:Array.from({length:n},(_,i)=>join(edge(i,'a'),edge((i+1)%n,'b'),i===0?70:undefined)),
    finishes:[],fill:'loose-fiber'});
}

test('a node passing through a triangle interior remains on its original side, sharing no corner',()=>{
  const x=Float64Array.from([0,0,0,100,0,0,0,100,0,24,26,-2]);
  const prior=x.slice();prior[11]=3;
  const surface=surfaceContact(x,[0,3,6]);
  assert.equal(surface.resolve(prior,Uint8Array.from([0,0,0,1]),.7,.2),1);
  assert.ok(Math.abs(x[11]-.7)<1e-6);
  assert.deepEqual(x.slice(0,9),prior.slice(0,9));
});

test('independent crossing and coplanar overlap are detected, adjacent triangles can share a sewn rim',()=>{
  const faces=[0,3,6,9,12,15];
  const x=Float64Array.from([0,0,0,100,0,0,0,100,0,20,20,50,20,20,-50,55,30,45]);
  assert.ok(surfaceContact(x,faces).intersections()>0);
  x.set([20,20,0,40,20,0,40,40,0],9);
  assert.ok(surfaceContact(x,faces).intersections()>0);
  x.set([100,100,0],9);
  assert.equal(surfaceContact(x,[0,3,6,6,3,9]).intersections(),0);
});

test('curved seams and angular seams fit as single connected cloth without gluing the flat paper',()=>{
  for(const p of [tetra(true),curved(4)]){
    const saved=JSON.stringify(p);
    const status=assemblyStatus(p),placed=placement(p).cushion;
    assert.equal(status.kind,'sewn',status.reason);
    assert.ok(placed?.metrics.pressure);
    assert.equal(placed.metrics.intersections,0);
    assert.ok(placed.metrics.rmsStrain<.03);
    assert.notDeepEqual(placed.filled,placed.rest);
    const rims=new Map<string,number>();
    const view=buildAssemblyPiece(p,p.pieces[0],1);
    assert.equal(view.copies!.length,4);
    const faces:number[]=[];
    for(const [i,panel] of placed.panels.entries()){
      const {geometry:g}=view.copies![i];
      assert.equal(g.userData.copy,i);
      assert.ok(g.userData.seams.length>1);
      assert.equal(g.getAttribute('stitchMm').count,panel.particles.length);
      for(const [j,id] of panel.particles.entries()){
        assert.equal(g.getAttribute('position').getX(j),placed.filled[id*3]);
        assert.ok(Math.abs(g.getAttribute('stitchMm').getX(j)-panel.paper[j].x)<1e-4);
      }
      faces.push(...panel.triangles.map(i=>panel.particles[i]*3));
      for(let j=1;j<panel.outline.length;j++){
        const a=panel.particles[panel.outline[j-1]],b=panel.particles[panel.outline[j]];
        const edge=[a,b].sort((a,b)=>a-b).join(':');
        rims.set(edge,(rims.get(edge)??0)+1);
      }
    }
    assert.ok([...rims.values()].every(n=>n===2));
    assert.equal(surfaceContact(placed.rest,faces).intersections(),0);
    assert.equal(surfaceContact(placed.filled,faces).intersections(),0);
    assert.equal(JSON.stringify(p),saved);
  }
});

test('equal seam lengths alone cannot certify crossed connections or a failed cloth solve',()=>{
  for(const p of [tetra(false),curved(6)]){
    const status=assemblyStatus(p);
    assert.equal(status.kind,'unavailable');
    assert.equal(status.failure,'solver');
    assert.equal(renderAssemblyReview(p),undefined);
  }
});
