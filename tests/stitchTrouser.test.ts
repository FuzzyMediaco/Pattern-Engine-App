import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DOMImplementation,DOMParser,XMLSerializer} from '@xmldom/xmldom';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern,updateLocalGuide} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {sampleGeometry} from '../src/local/developable/geometry';
import {exportBlockers} from '../src/utils/exportReadiness';
import {buildStandaloneSvg} from '../src/utils/patternExporter';
import {trouserAssembly} from '../src/stitch/trouserAssembly';
import {waistPlan} from '../src/stitch/trouserWaist';
import {emptyPlan,sampleTrousers,type TrouserPlan} from '../src/stitch/plan';
import {issueCode} from '../src/stitch/issue';
import type {PatternPiece} from '../src/types/pattern';

Object.assign(globalThis,{DOMParser,XMLSerializer,document:{implementation:new DOMImplementation()}});
function draft(change:Partial<TrouserPlan>={}){
  const m={...sampleTrousers(),...change};
  return draftLocalPattern({
    stitch:{...emptyPlan(),trousers:m},constructionId:'stitch-trousers',objectName:'First pair',
    category:'Clothing',baseSize:'Custom',subSilhouette:'Woven trousers',primaryColor:'#624730',
    targetDimensionsSummary:'',scaleMm:{width:600,height:1100},unitSystem:'mm',seamAllowanceMm:10,
    fabricType:'twill',closures:[],gradingStyle:'single-size',sourceType:'prompt',additionalNotes:'',
  });
}

// Walk the adaptive boundary independently from the graph's saved measurements.
function walk(piece:PatternPiece,...ids:string[]){
  const {points,ranges}=sampleGeometry(piece.geometry!);
  let length=0;
  for(const id of ids){
    const {start,end}=ranges.get(id)!;
    for(let i=start;i<end;i++){
      const a=points[i],b=points[(i+1)%points.length];
      length+=Math.hypot(b.x-a.x,b.y-a.y);
    }
  }
  return length;
}
function near(a:number,b:number,tol=.1){assert.ok(Math.abs(a-b)<tol,a+' ≠ '+b)}
test('woven trousers fit from named measurements and registered seam stations',()=>{
  for(const m of [
    sampleTrousers(),
    {...sampleTrousers(),seat:900,band:800,thigh:525,hem:435,inseam:695,frontRise:265,backRise:340},
    {...sampleTrousers(),position:'over' as const,seat:1250,band:1160,thigh:740,hem:740,frontRise:420,backRise:490},
    {...sampleTrousers(),band:890,hem:810,inseam:865,ease:130},
  ]){
    const p=draft(m);
    assert.deepEqual(exportBlockers(p),[]);
    const [a,b,c,d]=p.pieces;
    assert.ok(a.mirror&&b.mirror&&a.cutQty===2&&b.cutQty===2);
    near(walk(a,'hip','seat','outer','outerLand'),walk(b,'hip','seat','outer','outerLand'));
    for(const leg of [a,b]){
      near(walk(leg,'innerLand','inner'),m.inseam);
      near(Math.max(...leg.seamAllowanceVerticesMm!.map(p=>p.y))-leg.heightMm,30);
    }
    near(walk(a,'fork','rise')+c.heightMm/2,m.frontRise);
    near(walk(b,'fork','rise')+d.heightMm/2,m.backRise);
    near(walk(a,'hem')+walk(b,'hem'),m.hem);
    near(2*walk(a,'waist'),c.widthMm);
    near(2*walk(b,'waist'),d.widthMm);
    assert.ok(c.widthMm+d.widthMm>=m.seat+50);
    const atSeat=(piece:PatternPiece)=>piece.constructionMarks!.find(mark=>mark.label==='Seat level')!.points;
    near([a,b].reduce((total,p)=>{const [u,v]=atSeat(p);return total+2*(v.x-u.x)},0),m.seat+m.ease);
  }
});
test('maternity request gives a fitting study without inferring dimensions from the wearer’s weight',()=>{
  const first=localDesign('Make flowy adjustable maternity pants, beginner, 190 lbs, 15 weeks pregnant, 5\'9"');
  const p=draftLocalPattern(first);
  assert.deepEqual(first.stitch?.trousers?.confirmed,[]);
  assert.deepEqual(exportBlockers(p),[]);
  const belt=waistPlan(first.stitch!.trousers!);
  assert.deepEqual(belt.settings,[960,980,1000,1020,1040,1060,1080]);
  assert.equal(belt.released,1130);
  assert.ok(belt.elasticCut-15>=belt.rear/2+20);
  assert.equal(p.constructionGraph!.sizes[0].openings.filter(x=>x.label.includes('elastic exit')).length,2);
  const loading=p.constructionGraph!.sizes[0].openings.find(x=>x.label==='Threading access')!;
  assert.equal(loading.minimumMm,80);
  const order=p.techPack.assemblySteps.map(step=>step.title);
  assert.ok(order.indexOf(loading.step)>order.indexOf('Check every setting and the release'));
  const q=draftLocalPattern(localDesign('Switch to fabric side tabs, no elastic',p.draftSpec));
  assert.deepEqual(exportBlockers(q),[]);
  const tab=q.pieces.find(x=>x.pieceKey==='waistTab')!;
  assert.ok(tab);
  assert.equal(tab.constructionMarks!.filter(x=>x.copy===0&&x.label.startsWith('Hole')).length,4);
  assert.ok(!q.techPack.notions.some(n=>/elastic/i.test(n.item)));
  assert.notEqual(q.pieces[1].pathD,p.pieces[1].pathD);
  near(walk(q.pieces[1],'innerLand','inner'),walk(p.pieces[1],'innerLand','inner'));
  near(walk(q.pieces[1],'hem'),walk(p.pieces[1],'hem'));
  const paper=buildStandaloneSvg(q,{multiSize:false,showSeamAllowance:true});
  assert.match(paper,/Release tab/);
  assert.match(paper,/Hole 4/);
  const restored=readProjectJson(JSON.stringify(q));
  assert.equal(issueCode(q),issueCode(restored));
  assert.deepEqual(exportBlockers(updateLocalGuide(restored,9)),[]);
});
test('elastic swatch, recovery, paired pitch, closure travel and fully released clearance have separate checks',()=>{
  const t=sampleTrousers();
  const a=waistPlan({...t,testedStretchPct:10,recoveryPct:99});
  const b=waistPlan({...t,testedStretchPct:70,recoveryPct:100});
  assert.ok(a.reachAtFirst!<b.reachAtFirst!);
  assert.equal(b.reachAtFirst,b.released);
  assert.throws(()=>draft({adjuster:'tabs',pitch:10}),/20 mm/);
  assert.throws(()=>draft({travel:118}),/whole number/);
  assert.throws(()=>draft({recoveryPct:74}),/recovered/);
  assert.throws(()=>draft({adjuster:'none',travel:0}),/cannot pass/);
  assert.throws(()=>draft({thigh:1100}),/thigh/);
  const wide=waistPlan({...t,band:860});
  assert.ok(wide.elasticCut-15>=wide.rear/2+20);
});
test('reject stale marks, changed supplies and orphaned release steps before print',()=>{
  const a=draft(),b=draft(),c=draft(),d=draft();
  a.draftSpec!.stitch!.trousers!.travel=80;
  b.pieces[2].gradedContours[0].constructionMarks![0].points[0].x+=5;
  c.techPack.assemblySteps.splice(-2,1);
  d.techPack.notions.pop();
  for(const p of [a,b,c,d])assert.ok(exportBlockers(p).length>0);
});
test('draped and construction views place all physical copies and register the same side, crotch and inseam rails',()=>{
  for(const p of [draft(),draft({adjuster:'tabs',pitch:20})]){
    for(const pose of ['relaxed','construction'] as const){
      const panels=p.pieces.map(piece=>{
        const shape=trouserAssembly(p,piece,1,pose)!;
        assert.equal(shape.instances.length,piece.cutQty);
        assert.equal(shape.geometry.getAttribute('stitchMm').count,shape.geometry.getAttribute('position').count);
        assert.ok(shape.geometry.getAttribute('position').array.every(Number.isFinite));
        return shape;
      });
      const [a,b]=panels.map(s=>s.geometry.getAttribute('position'));
      for(let j=0;j<=80;j++){
        const i=j*41;
        for(const q of j>=30?[i,i+40]:[i+40])for(let axis=0;axis<3;axis++)near(a.getComponent(q,axis),b.getComponent(q,axis),.002);
        if(j<30){near(a.getX(i),0);near(b.getX(i),0)}
      }
      panels.forEach(p=>{p.geometry.dispose();p.seamLineGeometry.dispose()});
    }
  }
});

test('narrow mirrored templates label buttonholes once, clear of grain and type, while preserving both transfers', () => {
  for (const travel of [40, 120, 240]) {
    const q = draft({ adjuster: 'tabs', travel, pitch: 20 });
    const file = buildStandaloneSvg(q, { multiSize: false, showSeamAllowance: true });
    const svg = new DOMParser().parseFromString(file, 'image/svg+xml');
    const groups = Array.from(svg.getElementsByTagName('g'));
    const tab = groups.find((e) => e.getAttribute('data-piece-key') === 'waistTab')!;
    const labels = Array.from(tab.getElementsByTagName('text'));
    const holes = labels.filter((t) => t.textContent?.startsWith('Hole '));
    assert.equal(holes.length, travel / 40 + 1);
    assert.equal(
      Array.from(tab.getElementsByTagName('title')).filter((t) => t.textContent?.startsWith('Hole ')).length,
      2 * holes.length,
    );
    const first = Number(holes[0].getAttribute('x'));
    for (const label of labels) {
      const y = Number(label.getAttribute('y'));
      assert.ok(y < 11 || y > 18);
      if (holes.includes(label)) assert.ok(y > 23 && y < 26);
      else
        assert.ok(
          Number(label.getAttribute('x')) +
            Number(label.getAttribute('font-size')) * label.textContent!.length * 0.32 <
            first,
        );
    }
    const backing = groups.find((e) => e.getAttribute('data-piece-key') === 'buttonBacking')!;
    assert.match(backing.textContent!, /No allowance/);
    assert.equal(
      Array.from(backing.getElementsByTagName('path')).filter((e) => e.getAttribute('stroke-width') === '0.45')
        .length,
      0,
    );
  }
});
