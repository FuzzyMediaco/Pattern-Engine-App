import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser,DOMImplementation,XMLSerializer} from '@xmldom/xmldom';
import * as T from 'three';
import {unnamedDraft} from './fixtures/unnamedStudy';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {programSpec} from '../src/engineering/workspace';
import type {ProgramTool} from '../src/engineering/program';
import {walkLayeredShell} from '../src/engineering/placementLayers';
import {assemblyStatus,buildAssemblyPiece,prepareAssembly,renderAssemblyReview} from '../src/utils/assemblyPreview';
import {placement,ringMotion} from '../src/engineering/sewnSurface';
import {placeRing,placeCushion} from '../src/engineering/placement';
import {bodyLandmarks,bodySection,posture} from '../src/engineering/mannequin';
import {fabricSwatch,relaxCloth,type ClothPanel} from '../src/local/developable/clothRelax';

Object.assign(globalThis,{DOMImplementation,DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
const draft=(prompt:string)=>draftLocalPattern(localDesign(prompt));
const near=(value:number,expected:number,tolerance=.2)=>assert.ok(Math.abs(value-expected)<tolerance,
  'Measured '+value+', expected '+expected+' within '+tolerance);

test('the skirt seam graph closes at the zipper, waist and hem, retaining the physical copy and stock coordinates',async()=>{
  const p=draft('Purple maxi skirt');
  await prepareAssembly(p);
  const result=assemblyStatus(p);
  assert.equal(result.kind,'sewn',result.reason);
  const ring=placement(p).ring!;
  assert.equal(placement(p).ring,ring);
  assert.equal(ring.zipper?.mm,p.draftSpec!.options!.openingMm);
  const gore=p.pieces.find(p=>p.pieceKey==='gore')!;
  const panels=ring.surfaces.filter(s=>s.piece===gore.pieceKey);
  const view=buildAssemblyPiece(p,gore,1);
  assert.equal(view.copies!.length,gore.cutQty);
  for(const [i,s] of panels.entries()){
    const next=panels[(i+1)%panels.length];
    const g=view.copies![i].geometry;
    assert.equal(g.userData.copy,i);
    assert.equal(g.userData.sourceChordToleranceMm,.015);
    assert.equal(g.userData.allowance,gore.seamAllowanceVerticesMm);
    assert.equal(g.getAttribute('position').count,g.getAttribute('stitchMm').count);
    assert.equal(g.getAttribute('uv').count,s.particles.length);
    assert.ok(g.userData.seams.length>=2);
    for(let j=0;j<=s.rows;j++)
      assert.equal(s.particles[j*(s.columns+1)+s.columns],next.particles[j*(next.columns+1)]);
  }
  assert.ok(ring.metrics.rmsStrain<.05);
  assert.equal(ring.metrics.penetrationMm,0);
  assert.equal(ring.metrics.seamGapMm,0);
  assert.equal(ring.metrics.pressure,false);
  near(ring.metrics.hemMm,Number(p.draftSpec!.options!.hemSweepMm));
});

test('measured ease stays fixed across jointed postures and the zipper moves only as far as the marked stop',()=>{
  const p=draft('Maxi skirt, waist 78 cm, hips 102 cm, hip drop 19 cm');
  const before=JSON.stringify(p);
  const ring=placement(p).ring!,body=bodyLandmarks(p)!;
  assert.equal(body.source,'measured');
  near(body.waist,780);near(body.hip,1020);
  const [standing,seated,reaching]=ring.metrics.fit!;
  assert.equal(standing.source,'measured');
  assert.equal(seated.source,'estimated');
  assert.equal(reaching.source,'estimated');
  near(standing.waistClearanceMm,body.ease.waist);
  near(standing.hipClearanceMm,body.ease.hip,1);
  assert.ok(seated.hipClearanceMm<standing.hipClearanceMm);
  assert.ok(bodySection(body,0,'reaching').girth>body.waist);
  assert.notDeepEqual(posture(ring.draped,body,'seated'),ring.draped);
  const meshes=p.pieces.flatMap(piece=>{
    const surface=buildAssemblyPiece(p,piece,1);
    return surface.copies!.map(({geometry,seamLineGeometry},copy)=>{
      const mesh=new T.Mesh(geometry);
      mesh.userData={copy,pieceKey:piece.pieceKey};
      mesh.add(new T.Line(seamLineGeometry));
      return mesh;
    });
  });
  const motion=ringMotion(p,1,meshes,'relaxed')!;
  const g=meshes.find(m=>m.userData.pieceKey==='gore')!.geometry;
  const position=g.getAttribute('position'),weights=g.getAttribute('tape');
  const rest=position.array.slice();
  motion.set('standing',1,false);
  assert.ok(position.getX(0)<rest[0]-20);
  for(let i=0;i<weights.count;i++)if(weights.getY(i)>=ring.zipper!.mm)
    near(position.getX(i),rest[i*3],.001);
  motion.set('seated',1,true);
  const band=meshes.find(m=>m.userData.pieceKey==='band')!.geometry.getAttribute('position');
  // Folding and skin contact must not collapse the two layers to one depth.
  const edge=Math.round(ring.width/2),inner=band.count-ring.width-1+edge;
  assert.ok(Math.abs(band.getZ(edge)-band.getZ(inner))>.1);
  motion.set('standing',0,false);
  assert.deepEqual(position.array,rest);
  motion.dispose();
  assert.equal(JSON.stringify(p),before);
});

test('same paper, different stock produces a repeatable, non-identical cloth settle',()=>{
  const p=draft('flared maxi skirt');
  const solve=(fabricType:string)=>placeRing({...p,draftSpec:{...p.draftSpec!,fabricType}})!;
  const a=solve('canvas'),b=solve('silk'),c=solve('canvas');
  near(a.metrics.waistMm,b.metrics.waistMm);
  near(a.metrics.hemMm,b.metrics.hemMm);
  assert.deepEqual(a.draped,c.draped);
  assert.notDeepEqual(a.draped,b.draped);
  assert.equal(fabricSwatch('silk',{bend:2.1}).bend,2.1);
  assert.equal(a.metrics.stepSeconds,1/240);
});

test('the two skins and strip stay registered at every corner, including the closed turning gap',()=>{
  const p=draft('padded square cushion');
  const solved=placeCushion(p)!;
  assert.ok(solved.metrics.pressure);
  assert.ok(solved.metrics.rmsStrain<.05);
  const [a,b,band]=solved.panels;
  const n=a.outline.length;
  for(let i=0;i<n;i++) {
    assert.equal(a.particles[a.outline[i]],band.particles[i]);
    assert.equal(b.particles[b.outline[i]],band.particles[band.particles.length-n+i]);
  }
  assert.notDeepEqual(solved.filled,solved.rest);
  const graph=p.constructionGraph!.sizes[0];
  graph.joins=graph.joins.filter(j=>!j.id.endsWith(' gap'));
  assert.equal(placeCushion(p),undefined);
  assert.equal(assemblyStatus(p).failure,'topology');
  assert.equal(renderAssemblyReview(p),undefined);
});

test('a closed two-copy envelope inflates, an open mesh or duplicate surface does not',()=>{
  const p=draftLocalPattern(programSpec({width:330,height:250,depth:178,title:'Soft envelope',material:'cotton',color:'#142e37',
    tool:{method:'program',panels:[{id:'body',form:'rect',size:['width','height'],copies:2}],
      joins:[{a:'body.1.all',b:'body.2.all',gap:80}],fill:true}},'mm','prompt',10));
  const solved=placeCushion(p)!;
  assert.ok(solved.metrics.pressure);
  const z=solved.filled.filter((_,i)=>i%3===2);
  assert.ok(Math.max(...z)>4&&Math.min(...z)<-4);
  const patch:ClothPanel={particles:[0,1,2],paper:[{x:0,y:0},{x:20,y:0},{x:0,y:20}],triangles:[0,1,2],grain:{x:0,y:1}};
  for(const sheets of [[patch],[patch,patch]]){
    const result=relaxCloth([0,0,0,20,0,0,0,20,0],sheets,fabricSwatch('cotton'),{fixed:new Set(),stuffed:true});
    assert.equal(result.metrics.pressure,false);
  }
});

test('missing cuff, detached sleeve and omitted hidden seam each prevent assembly review',()=>{
  const coat=draft('A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket');
  const cuff=coat.pieces.find(p=>/cuff/i.test(p.name))!;
  const arm=coat.pieces.find(p=>/sleeve/i.test(p.name))!;
  assert.ok(cuff&&arm);
  const missing=structuredClone(coat);
  missing.pieces=missing.pieces.filter(p=>p.pieceKey!==cuff.pieceKey);
  const detached=structuredClone(coat);
  const graph=detached.constructionGraph!.sizes[0];
  graph.joins=graph.joins.filter(j=>j.a.piece!==arm.pieceKey&&j.b.piece!==arm.pieceKey);
  const hidden=unnamedDraft(32,24);
  const layer=hidden.pieces.find(p=>p.fabricZone==='Lining')!;
  const joins=hidden.constructionGraph!.sizes[0].joins;
  joins.splice(joins.findIndex(j=>[j.a.piece,j.b.piece].includes(layer.pieceKey)),1);
  for(const p of [missing,detached,hidden]) {
    const result=assemblyStatus(p);
    assert.equal(result.kind,'unavailable');
    assert.equal(result.failure,'topology');
    assert.equal(renderAssemblyReview(p),undefined);
  }
  assert.equal(assemblyStatus(coat).kind,'sewn');
  assert.equal(assemblyStatus(unnamedDraft(32,24)).openings,2);
});


test('independent lined faces register to a continuous or segmented wall by joins, including after reload',()=>{
  const points:[number,number][]=[[0,0],[44,0],[144,37],[206,0],[265,0],[265,155],[0,155]];
  for(const split of [false,true]){
    const tool:ProgramTool={
      method:'program',
      panels:[{id:'alpha',form:'path',points},{id:'beta',form:'path',points}],
      joins:[],
      features:[{kind:'lining',fabric:'cotton'},{kind:'zip',panel:'alpha',lengthMm:124,centerMm:130,topMm:67}],
    };
    if(split){
      for(let i=0;i<points.length;i++){
        const id='s'+i,e='e'+(i+1);
        tool.panels.push({id,form:'rect',size:['walk(alpha.'+e+')','depth']});
        tool.joins!.push(
          {a:id+'.top',b:'alpha.'+e,orientation:'opposite'},
          {a:id+'.bottom',b:'beta.'+e,orientation:'same'},
          {a:id+'.left',b:'s'+((i+1)%points.length)+'.right'},
        );
      }
    }else{
      tool.panels.push({id:'delta',form:'band',profile:'alpha',size:['depth']});
      tool.joins!.push(
        {a:'delta.near',b:'alpha.all'},
        {a:'delta.far',b:'beta.all',orientation:'same'},
        {a:'delta.seamStart',b:'delta.seamEnd'},
      );
    }
    const draft=draftLocalPattern(programSpec({width:265,height:155,depth:51,title:'Contour',material:'canvas',color:'#356262',tool},
      'mm','prompt',8));
    const p:typeof draft=JSON.parse(JSON.stringify(draft));
    const result=assemblyStatus(p);
    assert.equal(result.kind,'sewn',result.reason);
    assert.equal(result.openings,1);
    const surfaces=new Map(p.pieces.map(c=>[c.pieceKey,buildAssemblyPiece(p,c,1)]));
    const mesh=(k:string)=>surfaces.get(k)!.geometry;
    for(const view of surfaces.values())assert.equal(view.schematic,undefined);
    for(const id of ['alpha','at-lining-alpha'])assert.equal(mesh(id).userData.holes.length,1);
    for(const id of ['beta','at-lining-beta'])assert.equal(mesh(id).userData.holes.length,0);
    near(mesh('alpha').userData.openings[0].mm,110);
    const a=mesh('alpha').getAttribute('position'),b=mesh('beta').getAttribute('position');
    for(let j=0;j<points.length;j++){
      near(a.getZ(j)-b.getZ(j),51);
      if(!split)continue;
      const strip=mesh('s'+j).getAttribute('position');
      for(const [k,edge] of [[j,1],[(j+1)%points.length,0]]){
        near(a.getX(k),strip.getX(edge),.001);
        near(a.getY(k),strip.getY(edge),.001);
        near(a.getZ(k),strip.getZ(edge),.001);
      }
    }
    const graph=p.constructionGraph!.sizes[0];
    graph.joins=graph.joins.filter(j=>!(!j.overlay&&j.a.piece.startsWith('s')&&j.b.piece.startsWith('s')||j.a.piece==='delta'&&j.b.piece==='delta'));
    assert.equal(walkLayeredShell(graph,tool.panels.map(panel=>({id:panel.id,quantity:1})),
      new Map(p.pieces.map(c=>[c.pieceKey,c]))),undefined);
  }
});
