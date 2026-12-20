import test from 'node:test';
import assert from 'node:assert/strict';
import type {ConstructionJoin,UniversalPatternBundle as Pattern} from '../src/types/pattern';
import {conflictingLoop,poseEvidence} from '../src/engineering/poseEvidence';

const rim=(piece:string,copy=0)=>({kind:'rim' as const,piece,copy,start:0,end:1});
const seam=(id:string,a:string,b:string,same=false):ConstructionJoin=>({
  id,a:rim(a),b:rim(b),step:'join',orientation:same?'same':'opposite',easeRatio:1
});
const start=seam('J1','base','b'),left=seam('J2','b','c'),right=seam('J3','c','d',true),end=seam('J4','d','b');
test('an odd reversal returns its actual cycle, not the incoming branch or an unrelated component',()=>{
  const joins=[seam('J0','x','z'),start,left,right,end];
  assert.deepEqual(conflictingLoop(joins)?.map(j=>j.id).sort(),['J2','J3','J4']);
  for(const change of [{overlay:'both' as const},{insertion:'layer'},{a:rim('c',1)},{orientation:'opposite' as const}])
    assert.equal(conflictingLoop([start,left,{...right,...change},end]),undefined);
  assert.equal(conflictingLoop([seam('t','a','a',true)])?.[0].id,'t');
  assert.equal(conflictingLoop([left,right,seam('2','d','b',true)]),undefined);
});
test('repair evidence targets the failed copies and never includes screenshots, full prompts or unrelated labels',()=>{
  const status={kind:'unavailable' as const,reason:'No pose.',missing:['hidden name'],copies:5};
  const p={baseSize:'test',pieces:[{pieceKey:'side',name:'hidden name',catalogDrawing:{svg:'<svg/>',cutInstructions:'Sample'},
    verticesMm:[{x:0,y:0},{x:480,y:0},{x:480,y:320},{x:0,y:320}]}],
    constructionGraph:{sizes:[{size:'test',joins:[start,{...seam('rail','b','side'),b:rim('side',2)}]}]}} as Pattern;
  const out=poseEvidence(p,status,['No pose']);
  assert.match(out,/recurred/);assert.match(out,/side\.3\[0→480\]/);
  assert.doesNotMatch(out,/hidden name|base\.1|No pose\.\./);
  const g=p.constructionGraph!.sizes[0];
  g.joins[1].b={...rim('side',2),start:0.5,end:1.25};
  assert.match(poseEvidence(p,status),/side\.3\[240→560\]/);
  g.joins[1].b={...rim('side',2),start:3.5,end:0.25};
  assert.match(poseEvidence(p,status),/side\.3\[1440→1720\]/);
  g.joins=[start,left,right,end];
  assert.match(poseEvidence(p,status),/cycle reverses/);
  g.joins=Array.from({length:150},(_,i)=>seam('s'+i,'a'.repeat(36)+i,'q'.repeat(36)));
  assert.ok(poseEvidence(p,status).length<=1200);
});
