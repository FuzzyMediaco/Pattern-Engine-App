import {test} from 'node:test';
import assert from 'node:assert/strict';
import {offsetBoundaries,hasCrossingBoundary} from '../src/local/offsetBoundaries';
import {programSpec} from '../src/engineering/workspace';
import {draftLocalPattern} from '../src/local/construction';
import type {ProgramTool} from '../src/engineering/program';
import {readProjectJson} from '../src/local/libraryFormat';
import {reviewPacket} from '../src/engineering/review';
import {exportBlockers} from '../src/utils/exportReadiness';

function draft(tool:ProgramTool){
  return draftLocalPattern(programSpec({
    title:'Rim study',width:220,height:115,depth:32,color:'#123456',material:'cotton',tool,
  },'mm','prompt'));
}
const rim:ProgramTool={method:'program',
 panels:[{id:'faces',form:'rect',size:['width','height'],copies:3}],
 joins:[{a:'faces.*.right',b:'faces.next.left'}],
 finishes:[{edge:'faces.*.top',how:'bind'},{edge:'faces.*.bottom',how:'bind'}]};
test('two rings on three master copies need two sets of tails and six measured edges',()=>{
  const p=draft(rim);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
  const proof=JSON.parse(reviewPacket(p,'Check both openings.'));
  assert.match(proof.binding.calculation,/1320 mm of edge \+ 160 mm for ends/);
  assert.equal(proof.binding.stock,'1500 mm including ends');
  assert.equal(p.techPack.notions.find(n=>n.item==='Bias binding')!.quantity,proof.binding.stock);
});
test('one continuous boundary across a join counts every curved and straight subedge just once',()=>{
  const p=draft({method:'program',panels:[
   {id:'a',form:'rect',size:[240,115]},
   {id:'b',form:'path',points:[[0,0],[240,0],[240,100],[120,252,0,100]]}
  ],joins:[{a:'a.bottom',b:'b.e1'}],finishes:[
    {edge:'a.top:right',how:'bind'},{edge:'a.left',how:'bind'},{edge:'b.e2:e4',how:'bind'}]});
  const proof=JSON.parse(reviewPacket(p,'Keep the lower piece.'));
  const sum=p.pieces.reduce((total,v)=>{
    const points=v.verticesMm;
    return total+points.reduce((s,a,i)=>{
      const b=points[(i+1)%points.length];
      return s+Math.hypot(a.x-b.x,a.y-b.y);
    },0);
  },-480);
  assert.match(proof.binding.calculation,/\+ 80 mm for ends/);
  assert.ok(Math.abs(sum-Number(proof.binding.calculation.split(' ')[3]))<.01);
  assert.equal(proof.binding.stock,50*Math.ceil((sum+80)/50)+' mm including ends');
});
test('a straight opening inside a sewn run is cut to the two real widths, marked and issued',()=>{
  const tool:ProgramTool={method:'program',panels:[{id:'ply',form:'path',copies:2,
    points:[[0,0],[220,0],[220,30],[220,85],[220,115],[0,115]]}],
    joins:[{a:'ply.1.e2',b:'ply.2.e2',orientation:'same'},{a:'ply.1.e4',b:'ply.2.e4',orientation:'same'}],
    finishes:[{edge:'ply.*.e3',how:'hem',allowance:14},{edge:'ply.*.e5:e6',how:'bind'},{edge:'ply.*.e1',how:'bind'}]};
  const p=draft(tool);
  const cut=p.pieces[0].seamAllowanceVerticesMm!;
  assert.equal(hasCrossingBoundary(cut),false);
  for(const x of [228,234])for(const y of [30,85])assert.ok(cut.some(q=>q.x===x&&q.y===y));
  assert.equal(p.pieces[0].constructionMarks?.filter(m=>m.label==='Hem stop').length,4);
  assert.equal(p.techPack.assemblySteps.filter(s=>s.instruction.includes('14 mm turned in')).length,2);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(p))),[]);
});
test('a doubled-back edge or a stop without reinforcement stock stays blocked',()=>{
  for(const y of [-15,85]){
    const q=[[0,0],[220,0],[220,30],[220,y],[0,115]].map(([x,y])=>({x,y}));
    assert.throws(()=>offsetBoundaries(q,[8,y<0?8:0,14,8,8],new Set([2])));
  }
});
