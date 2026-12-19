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
