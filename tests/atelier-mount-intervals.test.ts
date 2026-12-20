import {test} from 'node:test';
import assert from 'node:assert/strict';
import {FeatureWork} from '../src/engineering/featureWork';
import {DraftConstraint,readDiagnostic,repairReading} from '../src/engineering/diagnostic';
import {mountingOrigins} from '../src/engineering/mountIntervals';
import {readProjectJson} from '../src/local/libraryFormat';
import {containsPlacement} from '../src/local/surfaceContainment';
import type {ComponentForm} from '../src/local/developable/design';
import {rectangle} from '../src/stitch/jacketWindow';
import {exportBlockers} from '../src/utils/exportReadiness';
import {blankPanel,patch,machineryDraft} from './fixtures/machinery';

const one=(form:ComponentForm,quantity=1)=>new FeatureWork({version:1,panels:[
  {id:'host',label:'Test',quantity,material:'Main',form}],joins:[],finishes:[]},8,
  {width:300,height:300,depth:10});
const strip={kind:'panel',width:300,height:120,corner:0} as const;
const walls=[
  {...patch,widthMm:103,heightMm:355,centerMm:66.5,topMm:35},
  {...patch,widthMm:187,heightMm:355,centerMm:366.5,topMm:35},
];

test('exact contact between two occupied pads survives drafting and portable replay',()=>{
  // The only possible new padded origin is x=128. No quarter station fits.
  assert.ok([0,.25,.5,.75,1].every(t=>(480-135)*t!==128));
  const p=machineryDraft([...walls,patch],blankPanel);
  const motion=p.draftSpec!.componentDesign!.motion!;
  assert.deepEqual(motion.map(m=>m.axis),[[66.5,35],[366.5,35],[195.5,173.5]]);
  const reopened=readProjectJson(JSON.stringify(p));
  assert.deepEqual(reopened.draftSpec!.componentDesign!.motion,motion);
  assert.deepEqual(exportBlockers(reopened),[]);
  assert.throws(()=>machineryDraft([...walls,{...patch,widthMm:116}],blankPanel),/clear fabric/);
});

test('an explicit position remains blocked with a verified repair option on the same host and copy',()=>{
  const exact={...patch,centerMm:240,topMm:98};
  assert.throws(()=>machineryDraft([...walls,exact],blankPanel),e=>{
    assert.ok(e instanceof DraftConstraint);
    const detail=readDiagnostic(e.message,JSON.parse(JSON.stringify(e.report)));
    const report=JSON.parse(repairReading(detail)!);
    assert.equal(report.operation,'mount');
    assert.equal(report.constraint,'clearance');
    assert.equal(report.piece,'outer');
    assert.equal(report.mount.copy,1);
    assert.equal(report.mount.occupied,2);
    assert.deepEqual(report.mount.requiredMm,[135,108]);
    assert.deepEqual(report.mount.alternative,{centerMm:195.5,topMm:98});
    const repaired=machineryDraft([...walls,{...exact,...report.mount.alternative}],blankPanel);
    assert.deepEqual(exportBlockers(repaired),[]);
    return true;
  });
  assert.equal(exact.centerMm,240);
});

test('a fixed center on curved cloth retains its exact horizontal coordinate',()=>{
  const w=one({kind:'circle',diameter:300});
  assert.ok(w.reserve(w.hosts[0],0,{left:45,top:82,width:58,height:78},0));
  const fit=w.place('Mount',{centerMm:55},70,20,8);
  assert.equal(fit.x,55);
  assert.ok(fit.top>=168&&fit.top<181);
  assert.ok(containsPlacement(fit.s.points,rectangle(fit.x,fit.y,86,36),.01));
});

test('pre-existing fits retain copy order, continuous repair honors left and top constraints',()=>{
  const w=one(strip,2);
  assert.ok(w.reserve(w.hosts[0],0,{left:0,top:0,width:88,height:120},0));
  assert.ok(w.reserve(w.hosts[0],0,{left:168,top:0,width:132,height:120},0));
  const original=w.place('Fixture',{topMm:35},60,54,10);
  assert.equal(original.copy,1);
  assert.equal(original.x,150);
  assert.throws(()=>w.place('Fixture',{topMm:35,copy:1},60,54,10,false,99),/clear fabric/);
  const fit=w.place('Fixture',{topMm:35,copy:1},60,54,10,false,98);
  assert.equal(fit.copy,0);
  assert.equal(fit.top,35);
  assert.equal(fit.left,98);
});

test('sloped opposite walls admit an isolated off-grid tangency and reject oversized hardware',()=>{
  const host={points:[[220/3,406/3],[230,57],[390,177],[170,232]].map(([x,y])=>({x:x-220/3,y:y-57})),width:390-220/3,height:175};
  const attempt=(width:number,max=150000)=>{
    let work=0;
    for(const {left,top} of mountingOrigins({host,width,height:88,minLeft:0,pad:6,used:[],corners:[],spend:n=>(work+=n)<=max}))
      if(containsPlacement(host.points,rectangle(left+width/2,top+44,width+12,100),.01))return {left,top};
    return undefined;
  };
  const fit=attempt(138);
  assert.ok(fit);
  assert.ok(Math.abs(fit.left-(146-220/3))<1e-7);
  assert.equal(fit.top,51);
  assert.equal(attempt(138.1),undefined);
  assert.equal(attempt(138,10),undefined);
});

test('forbidden folds remain exclusive even on a tangency between two reservations',()=>{
  const host={points:rectangle(150,60,300,120).slice(0,4),width:300,height:120};
  const used=[{left:0,top:0,width:88,height:120},{left:168,top:0,width:132,height:120}];
  const placements=(corner:number)=>[...mountingOrigins({host,width:60,height:54,top:35,minLeft:0,pad:10,used,
    corners:[corner],spend:()=>true})];
  assert.deepEqual(placements(111),[]);
  assert.deepEqual(placements(98),[{left:98,top:35}]);
});
