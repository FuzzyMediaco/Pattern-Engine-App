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
