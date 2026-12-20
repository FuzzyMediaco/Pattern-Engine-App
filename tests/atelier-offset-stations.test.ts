import assert from 'node:assert/strict';
import {test} from 'node:test';
import {offsetBoundaries,hasCrossingBoundary} from '../src/local/offsetBoundaries';
import {sampleGeometry} from '../src/local/developable/geometry';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import {readProjectJson} from '../src/local/libraryFormat';
import {exportBlockers} from '../src/utils/exportReadiness';
import type {ProgramTool} from '../src/engineering/program';
type Pt={x:number,y:number};
const dist=(p:Pt,a:Pt,b:Pt)=>{
 const dx=b.x-a.x,dy=b.y-a.y;
 const u=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));
 return Math.hypot(p.x-a.x-u*dx,p.y-a.y-u*dy);
};
function curve(h:number){
 const tool:ProgramTool={method:'program',panels:[{form:'path',id:'blade',points:[
 [0,0],[320,0],[320,96],[198,96],[178,96,169,h,131,h],[89,h,74,96,54,96],[0,96]]}],
 finishes:[{edge:'blade.all',how:'finish'}]};
 const p=draftLocalPattern(programSpec({width:320,height:h,depth:40,title:'Curve',color:'#556677',material:'canvas',tool},'mm','prompt'));
 return p;
}
for(const h of [174,197])test('a dense concave series at '+h+' mm can be trued without narrowing the allowance',()=>{
 const p=curve(h);
 assert.deepEqual(exportBlockers(p),[]);
 const piece=p.pieces[0],raw=sampleGeometry(piece.geometry!).points;
 assert.ok(raw.length>120);
 for(const pts of [raw,[...raw].reverse(),raw.slice(4).concat(raw.slice(0,4))]){
  const cut=offsetBoundaries(pts,pts.map(()=>8));
  assert.equal(hasCrossingBoundary(cut),false);
  for(const a of pts){
    const nearest=Math.min(...cut.map((q,i)=>dist(a,q,cut[(i+1)%cut.length])));
    assert.ok(nearest>7.999 && nearest<8.15, String(nearest));
  }
 }
 assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
});
test('a failed allowance cannot be auto-trimmed across a fold or a width change',()=>{
 const pts=curve(197).pieces[0].verticesMm;
 assert.throws(()=>offsetBoundaries(pts,pts.map((_,i)=>i?8:12)),/collapse/);
 assert.throws(()=>offsetBoundaries(pts,pts.map(()=>8),new Set([0])),/collapse/);
});

function reverseAllowance(p:Pt[],w:number[]){
  const rev=[...w].reverse();
  return offsetBoundaries([...p].reverse(),rev.slice(1).concat(rev[0]));
}

test('at a recessed angle, trim sampled runs to the full-width miter, regardless of winding',()=>{
  const points=[{x:0,y:0}, {x:180,y:0}, {x:180,y:60}];
  for(let i=9;i>0;i--)points.push({x:95+1.6*i,y:60});
  for(let i=0;i<10;i++)points.push({x:95,y:60+1.9*i});
  points.push({x:95,y:114},{x:0,y:114});
  const widths=points.map(()=>8);
  for(const cut of [offsetBoundaries(points,widths),reverseAllowance(points,widths)]){
    assert.ok(cut.some(p=>p.x===103&&p.y===68));
    assert.equal(hasCrossingBoundary(cut),false);
    for(const a of points)assert.ok(Math.min(...cut.map((q,i)=>dist(a,q,cut[(i+1)%cut.length])))>=7.999);
  }
});

test('the end of a flush binding may extend to intersect the next sampled seam allowance',()=>{
  const points=[{x:0,y:0},{x:190,y:64}];
  for(let i=1;i<=12;i++)points.push({x:190,y:64+1.6*i});
  points.push({x:190,y:130},{x:0,y:130});
  const widths=points.map((_,i)=>i===0?0:8);
  for(const cut of [offsetBoundaries(points,widths),reverseAllowance(points,widths)]){
    const miter=cut.filter(p=>p.x===198).sort((a,b)=>a.y-b.y)[0];
    assert.ok(miter&&Math.abs(miter.y-64/190*miter.x)<.0001);
    assert.equal(hasCrossingBoundary(cut),false);
    assert.ok(cut.filter(p=>p.x>100).every(p=>p.x===198));
  }
});

test('a deep slot cannot disappear even when both walls have dozens of stations',()=>{
  const pts=[{x:0,y:0},{x:180,y:0},{x:180,y:80}];
  for(let i=0;i<=30;i++)pts.push({x:95,y:80-i*2});
  for(let i=1;i<12;i++)pts.push({x:95-i,y:20});
  for(let i=0;i<=30;i++)pts.push({x:83,y:20+i*2});
  pts.push({x:0,y:80});
  assert.throws(()=>offsetBoundaries(pts,pts.map(()=>8)),/collapse|overlap/);
});

function zig(steps:number){
  return [{x:0,y:0},...Array.from({length:2*steps+1},(_,i)=>({
    x:80+18*(i-steps)/steps, y:80*(1-Math.abs(i-steps)/steps),
  })),{x:160,y:0},{x:160,y:120},{x:0,y:120}];
}

test('a split acute return keeps the exact miter of the unsplit seam and a distant turned hem',()=>{
  const plain=zig(1);
  const reference=offsetBoundaries(plain,plain.map(()=>8));
  const y=80-8*Math.hypot(18,80)/18;
  assert.ok(reference.some(q=>q.x===80&&Math.abs(q.y-y)<.0001));
  for(const count of [4,55]){
    const pts=zig(count);
    const snapshot=structuredClone(pts);
    const lengths=[...pts.keys()].map(i=>i===pts.length-2?18:8);
    const cut=offsetBoundaries(pts,lengths,new Set([pts.length-2]));
    assert.deepEqual(pts,snapshot);
    assert.ok(cut.some(q=>q.x===80&&Math.abs(q.y-y)<.0001));
    assert.equal(Math.max(...cut.map(q=>q.y)),138);
    for(const path of [pts,[...pts].reverse(),pts.slice(count).concat(pts.slice(0,count))]){
      const stock=offsetBoundaries(path,path.map(()=>8));
      assert.equal(hasCrossingBoundary(stock),false);
      for(const a of path)assert.ok(Math.min(...stock.map((q,i)=>dist(a,q,stock[(i+1)%stock.length])))>=7.999);
      // New stations may subdivide rails but cannot move even one boundary.
      for(const a of stock)assert.ok(Math.min(...reference.map((q,i)=>dist(a,q,reference[(i+1)%reference.length])))<.0002);
      for(const a of reference)assert.ok(stock.some(q=>Math.hypot(q.x-a.x,q.y-a.y)<.0002));
    }
  }
});

test('a fillet smaller than the seam stock and a curved V produce usable custom panel cuts',()=>{
  for(const points of [
    [[0,0],[180,0],[180,60],[98,60],[98,63,'-pi/2',95,63],[95,114],[0,114]],
    [[0,0],[62,0],[67,30,80,80],[93,30,98,0],[160,0],[160,120],[0,120]],
  ]){
    const tool:ProgramTool={method:'program',panels:[{id:'sample',form:'path',points}],
      finishes:[{edge:'sample.all',how:'finish'}]};
    const p=draftLocalPattern(programSpec({width:180,height:120,depth:32,title:'Recessed contour',color:'#556677',material:'canvas',tool},'mm','prompt'));
    assert.deepEqual(exportBlockers(p),[]);
    const piece=p.pieces[0];
    const stitch=sampleGeometry(piece.geometry!).points;
    const stock=piece.seamAllowanceVerticesMm!;
    assert.ok(stitch.length>stock.length);
    assert.deepEqual(piece.verticesMm,stitch);
    const back=reverseAllowance(stitch,stitch.map(()=>8));
    assert.equal(back.length,stock.length);
    for(const cut of [stock,back]){
      assert.equal(hasCrossingBoundary(cut),false);
      if(points.length===7&&points[4].length===5)assert.ok(cut.some(p=>p.x===103&&p.y===68));
      for(const a of stitch)assert.ok(Math.min(...cut.map((q,i)=>dist(a,q,cut[(i+1)%cut.length])))>=7.999);
    }
    assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  }
});

test('a narrow return with opposing walls or a width change inside the proposed trim stays blocked',()=>{
  const pts=zig(20);
  const slit=pts.map((p,i)=>i>=1&&i<=41?{x:80+(p.x-80)/3,y:p.y}:p);
  assert.throws(()=>offsetBoundaries(slit,slit.map(()=>8)),/collapse|overlap/);
  assert.throws(()=>offsetBoundaries(pts,pts.map((_,i)=>i===19?12:8)),/collapse|overlap/);
});
