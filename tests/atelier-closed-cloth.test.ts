import {test} from 'node:test';
import {relaxCloth,fabricSwatch} from '../src/local/developable/clothRelax';
import {localDesign} from '../src/atelier/localDesign';
import {programSpec} from '../src/engineering/workspace';
import {traceRef} from '../src/local/graphBuilder';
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

test('contact checks reach between body samples and reject duplicate faces as a volume',()=>{
  const points=[-8,-6,0,8,-6,0,0,12,0];
  const panel={particles:[0,1,2],paper:[{x:-8,y:-6},{x:8,y:-6},{x:0,y:12}],triangles:[0,1,2],grain:{x:0,y:1}};
  const sample=(x:Float64Array,i:number,margin:number,fix:boolean)=>{
    if(Math.hypot(x[i],x[i+1])>1)return 0;
    const inside=Math.max(0,2+margin-x[i+2]);
    if(fix)x[i+2]+=inside;
    return inside;
  };
  const material=fabricSwatch('cotton');
  const blocked=relaxCloth(points,[panel],material,{fixed:new Set([0,1,2]),ticks:1,body:sample});
  assert.equal(blocked.metrics.penetrationMm,0);
  assert.equal(blocked.metrics.surfacePenetrationMm,2);
  const free=relaxCloth(points,[panel],material,{fixed:new Set(),ticks:1,body:sample});
  assert.equal(free.metrics.surfacePenetrationMm,0);
  const duplicate=relaxCloth(points,[panel,{...panel,triangles:[0,2,1]}],material,{fixed:new Set(),stuffed:true});
  assert.equal(duplicate.metrics.pressure,false);
});

test('dense continuous curves retain the rim registrations and enough interior fabric for fill',()=>{
  const p=draftLocalPattern(localDesign('Round cotton pillow'));
  const status=assemblyStatus(p);
  assert.equal(status.kind,'sewn',status.reason);
  const shell=placement(p).cushion!;
  assert.ok(shell.metrics.pressure&&shell.metrics.intersections===0);
  const [a,b]=shell.panels;
  assert.equal(a.outline.length,b.outline.length);
  assert.ok(a.outline.length>245&&a.particles.length>a.outline.length+24);
});

test('shallow gussets preserve exact fractional turning marks even next to a dense curve sample',()=>{
  for(const [depth,material] of [[38,'Main'],[60,'Main'],[80,'Contrast']] as const){
    const spec=programSpec({width:407,height:271,depth,title:'Oval study',material:'cotton',color:'#205056',
      tool:{method:'program',panels:[
        {id:'skin',form:'ellipse',size:['width','height'],copies:2,mirror:true},
        {id:'strip',form:'band',size:['depth'],profile:'skin',material},
      ],joins:[
        {a:'strip.seamStart',b:'strip.seamEnd'},
        {a:'skin.1.all',b:'strip.near'},
        {a:'skin.2.all',b:'strip.far',gap:'width/4'},
      ],fill:true}},'mm','prompt',10);
    const p=draftLocalPattern(spec);
    const status=assemblyStatus(p),shell=placement(p).cushion!;
    assert.equal(status.kind,'sewn',status.reason);
    assert.ok(shell.metrics.pressure);
    assert.equal(shell.metrics.intersections,0);
    assert.ok(shell.metrics.rmsStrain<.03&&shell.metrics.maxStrain<.25);
    const closed=p.constructionGraph!.sizes[0].joins.find(j=>j.id.endsWith(' gap'))!;
    const [near,far,wall]=shell.panels;
    assert.equal(near.outline.length,far.outline.length);
    const columns=near.outline.length;
    for(let i=0;i<columns;i++){
      const a=near.particles[near.outline[i]],b=far.particles[far.outline[i]];
      assert.equal(wall.particles[i],a);
      assert.equal(wall.particles[wall.particles.length-columns+i],b);
      assert.equal(shell.rest[3*a+2]-shell.rest[3*b+2],depth);
    }
    for(const ref of [closed.a,closed.b]){
      const panel=shell.panels.find(q=>q.piece===ref.piece&&q.copy===ref.copy)!;
      const track=traceRef(ref,p.pieces.find(q=>q.pieceKey===ref.piece)!);
      for(const end of [track[0],track.at(-1)!]){
        assert.ok(panel.outline.some(i=>Math.hypot(panel.paper[i].x-end.x,panel.paper[i].y-end.y)<.001));
      }
    }
  }
});
