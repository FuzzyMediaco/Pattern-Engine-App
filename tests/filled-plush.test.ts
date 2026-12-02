import {test} from 'node:test';
import assert from 'node:assert/strict';
import {exampleLoft,loftRing} from '../src/local/developable/loft';
import {stuffedLoftPoint} from '../src/local/developable/stuffedLoft';
import {appendageStation,developAppendage,type Appendage} from '../src/local/developable/appendage';

const dist = (a:number[],b:number[]) => Math.hypot(...a.map((v,i)=>v-b[i]));
test('filled shell preserves every panel width, neighboring panel boundaries and flat cap registration',()=>{
  const target=exampleLoft();
  const top=target.stations.length-1;
  for(let sector=0;sector<target.sides;sector++){
    for(let level=0;level<=top;level+=.25){
      const at=(u:number)=>stuffedLoftPoint(target,sector,u,level);
      const points=Array.from({length:129},(_,i)=>at(i/128));
      const arc=points.slice(1).reduce((sum,p,i)=>sum+dist(p,points[i]),0);
      const lo=Math.min(Math.floor(level),top-1), a=loftRing(target,lo), b=loftRing(target,lo+1);
      const next=(sector+1)%target.sides;
      const stationAt=(i:number)=>a[i].map((v,k)=>v+(level-lo)*(b[i][k]-v));
      const flatWidth=dist(stationAt(sector),stationAt(next));
      assert.ok(Math.abs(arc-flatWidth)<.001);
      assert.ok(dist(at(1),stuffedLoftPoint(target,next,0,level))<1e-8);
      if(level===0||level===top) {
        const midpoint=stationAt(sector).map((v,k)=>(v+stationAt(next)[k])/2);
        assert.ok(dist(midpoint,at(.5))<1e-8);
      }
    }
  }
});

test('changing the shaft or concentrating curl changes flat shapes at fixed root opening and length',()=>{
  const initial:Appendage={kind:'swept-appendage',reach:230,mouth:74,tipWidth:20,curlDegrees:125};
  const shaped:Appendage={...initial,shoulderMm:98,curlAtTip:true};
  const flat=developAppendage(initial).geometry;
  const next=developAppendage(shaped).geometry;
  assert.deepEqual(next.start,flat.start);
  assert.deepEqual(next.edges[0],flat.edges[0]);
  assert.notDeepEqual(next.edges.slice(1),flat.edges.slice(1));
  assert.equal(appendageStation(shaped,.22).halfWidth*2,98);
  const sample=Array.from({length:301},(_,i)=>appendageStation(shaped,i/300).center);
  assert.ok(Math.abs(sample.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-sample[i].x,p.y-sample[i].y),0)-230)<.01);
  assert.ok(appendageStation(shaped,.5).center.y<appendageStation(initial,.5).center.y);
  assert.throws(()=>developAppendage({...shaped,reach:55,shoulderMm:160}),/inner edge/);
});
