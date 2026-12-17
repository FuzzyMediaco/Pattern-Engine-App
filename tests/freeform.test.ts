import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { freeformSpec, type Freeform } from '../src/local/developable/freeform';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { measureRef } from '../src/local/graphBuilder';
import { buildStandaloneSvg } from '../src/utils/patternExporter';
import { exportBlockers } from '../src/utils/exportReadiness';
import { sameDraftGeometry } from '../src/ai/draftComparison';

Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });

const stock = {name:'A stepped soft sculpture',width:180,height:340,depth:60,material:'felt',color:'#78516A',units:'mm',sourceType:'prompt'} as const;
const tower:Freeform = {
  kind:'freeform', contour:[[.1,1],[.1,.7],[.15,.7],[.15,.3],[.4,.3],[.5,0],[.6,.3],[.8,.3],[.8,.7],[.9,.7],[.9,1]],
  smooth:false,construction:'gusset',seamMm:6,openingMm:78,
};
const lens:Freeform = {
  ...tower, contour:Array.from({length:36},(_,i)=>{
    const t=i*Math.PI/18;
    return [.5+.48*Math.cos(t),.5+.46*Math.sin(t)];
  }), smooth:true,construction:'padded',
};
const print = {multiSize:false,showSeamAllowance:true};
const make = (shape:Freeform)=>draftLocalPattern(freeformSpec(shape,stock));

test('an asymmetric stepped sketch makes a measured, unbroken shell with a matched gusset and a working turning gap',()=>{
  const pattern=make(tower);
  assert.deepEqual(exportBlockers(pattern),[]);
  const front=pattern.pieces.find(p=>p.pieceKey==='face')!, wall=pattern.pieces.find(p=>p.pieceKey==='wall')!;
  assert.equal(front.widthMm,180);
  assert.equal(front.heightMm,340);
  assert.equal(wall.heightMm,60);
  // Normalized footprint spans .8 units. Two diagonal slopes replace a 45 x 102 rectangle at the top.
  const perimeter = 180 + 2*(238+67.5+Math.hypot(22.5,102));
  assert.ok(Math.abs(wall.widthMm-perimeter)<1e-6);
  const graph=pattern.constructionGraph!.sizes[0];
  assert.equal(graph.openings.length,1);
  const gap=graph.openings[0].refs[0];
  assert.ok(Math.abs(measureRef(gap,pattern.pieces.find(p=>p.pieceKey===gap.piece)!)-78)<.01);
  assert.ok(pattern.pieces.every(p=>p.constructionMarks?.some(m=>m.kind==='notch')));
  assert.ok(pattern.techPack.notions.some(n=>n.item==='Stuffing'));
  assert.ok(pattern.techPack.assemblySteps.length<=7);
  assert.match(pattern.techPack.assemblySteps.map(s=>s.instruction).join(' '),/78 mm/);
  const svg=buildStandaloneSvg(pattern,print);
  assert.match(svg,/width="100" height="100"/);
  assert.equal(svg.match(/data-seam-path=/g)?.length,3);
  assert.ok(svg.includes(wall.seamAllowancePathD));
  assert.equal(buildStandaloneSvg(readProjectJson(JSON.stringify(pattern)),print),svg);
});

test('a densely sampled curve keeps an opening spanning multiple geometric edges, reflected seam and exported dimensions',()=>{
  const p=make(lens), [a,b]=p.pieces;
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(p.pieces.length,2);
  assert.match(a.pathD,/Q /);
  assert.equal(a.verticesMm.length,b.verticesMm.length);
  for (let i=0;i<a.verticesMm.length;i++){
    const u=a.verticesMm[i],v=b.verticesMm[(b.verticesMm.length-i)%b.verticesMm.length];
    assert.ok(Math.abs(u.x+v.x-stock.width)<.03 && Math.abs(u.y-v.y)<.03);
  }
  const gap=p.constructionGraph!.sizes[0].openings[0];
  assert.equal(gap.minimumMm,78);
  assert.ok(Math.abs(a.heightMm-stock.height)<.03 && Math.abs(a.widthMm-stock.width)<.03);
  assert.deepEqual(exportBlockers(updateLocalGuide(readProjectJson(JSON.stringify(p)),1)),[]);
  const changed=make({...lens,contour:[[0,0],[1,0],[.9,.4],[1,1],[0,.8],[.2,.4]]});
  assert.deepEqual(exportBlockers(changed),[]);
  assert.equal(sameDraftGeometry(p,changed),false);
  assert.notEqual(a.seamAllowancePathD,changed.pieces[0].seamAllowancePathD);
});

test('a reversed, explicitly closed trace produces one bound piece and measured binding stock',()=>{
  const contour=[...tower.contour].reverse();
  const p=make({...tower, construction:'flat',contour:[...contour,contour[0]],openingMm:0});
  assert.deepEqual(exportBlockers(p),[]);
  assert.equal(p.pieces.length,1);
  assert.equal(p.constructionGraph!.sizes[0].openings.length,0);
  assert.equal(p.seamAllowanceMm,0);
  assert.equal(p.techPack.notions.find(n=>n.item==='Bias binding')?.quantity,'1100 mm including ends');
  assert.ok(!p.techPack.notions.some(n=>n.item==='Stuffing'));
});

test('missing geometry, crossing curves, and inadequate openings fail before a substitute can print',()=>{
  assert.throws(()=>make({...tower,contour:[]}));
  assert.throws(()=>make({...tower,contour:[[0,0],[.5,.5],[1,1],[1,0],[0,1]]}),/cross|continuous/);
  assert.throws(()=>make({...tower,openingMm:500}),/opening|turn/i);
  const dirty=make(tower);
  dirty.pieces[0].seamAllowancePathD='M0 0L1 0L1 1Z';
  assert.throws(()=>buildStandaloneSvg(dirty,print));
});

test('window embroidery and turn marks transfer into the actual export and guide without inventing extra seams',()=>{
  const p=make({...tower,details:[{name:'Front windows',path:[[.3,.5],[.6,.5],[.6,.6],[.3,.6],[.3,.5]]}]});
  assert.deepEqual(exportBlockers(p),[]);
  const [front]=p.pieces;
  const wall=p.pieces.find(piece=>piece.pieceKey==='wall')!;
  const lines=front.constructionMarks!.filter(m=>m.label==='Detail 1');
  assert.equal(lines.length,1);
  assert.deepEqual(lines[0].points,[{x:54,y:170},{x:108,y:170},{x:108,y:204},{x:54,y:204},{x:54,y:170}]);
  const turns=wall.constructionMarks!.filter(m=>m.label.startsWith('Turn '));
  assert.equal(turns.length,tower.contour.length-1);
  for(const turn of turns){
    assert.equal(turn.points[0].x,turn.points[1].x);
    assert.equal(Math.abs(turn.points[0].y-turn.points[1].y),stock.depth);
  }
  assert.match(p.techPack.assemblySteps[1].diagramSvg,/54,170 108,170 108,204/);
  const reopened=readProjectJson(JSON.stringify(p));
  assert.deepEqual(exportBlockers(reopened),[]);
  assert.match(buildStandaloneSvg(reopened,print),/M 54 170 L 108 170 L 108 204/);
  assert.ok(p.techPack.notions.some(n=>n.item==='Embroidery thread'));
  assert.throws(()=>make({...tower,details:[{name:'Drift',path:[[0,0],[.6,.6]]}]}),/entirely inside/);
  // Both endpoints are inside an inverted U, the middle crosses its cutout.
  assert.throws(()=>make({...tower,contour:[[0,0],[1,0],[1,1],[.75,1],[.75,.4],[.25,.4],[.25,1],[0,1]],
    details:[{name:'Bridge',path:[[.1,.75],[.9,.75]]}]}),/entirely inside/);
});

test('requested dimensions are measured against the actual stitch paths and survive generic editing',()=>{
  for (const axis of ['width','height','depth'] as const) {
    const changed=freeformSpec(tower,stock);
    changed.scaleMm[axis]=stock[axis]+50;
    const pattern=draftLocalPattern(changed);
    assert.ok(exportBlockers(pattern).some(issue=>issue.includes('Requested ')));
  }
  const rectangle=make({...tower,contour:[[0,0],[.25,0],[.5,0],[1,0],[1,1],[0,1]]});
  const wall=rectangle.pieces.find(p=>p.pieceKey==='wall')!;
  assert.equal(wall.constructionMarks!.filter(mark=>mark.label.startsWith('Turn ')).length,3);
  assert.equal(wall.widthMm,2*(stock.width+stock.height));
});

test('varied custom sketches retain target dimensions and a complete sewing graph',()=>{
  for(let i=0;i<18;i++){
    const count=6+(i*7)%39;
    const contour:Freeform['contour']=Array.from({length:count},(_,j)=>{
      const t=(j/count)*2*Math.PI;
      const radius=.41+.065*Math.sin(2*t)+.018*Math.sin((i%9+1)*t);
      return [.5+radius*Math.cos(t),.5+radius*Math.sin(t)];
    });
    const width=150+i*3,height=230+i*5;
    const choice=(['flat','padded','gusset'] as const)[i%3];
    const spec=freeformSpec({...tower,contour,smooth:i%2===0,construction:choice,openingMm:0},{...stock,width,height});
    const pattern=draftLocalPattern(spec);
    assert.deepEqual(exportBlockers(pattern),[],String(i));
    const face=pattern.pieces[0];
    assert.ok(Math.abs(face.widthMm-width)<.03 && Math.abs(face.heightMm-height)<.03);
    if(choice!=='flat')assert.equal(pattern.constructionGraph!.sizes[0].openings.length,1);
    assert.ok(pattern.validation.maxDeltaMm<.01);
  }
});
