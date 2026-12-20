import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {localDesign} from '../src/atelier/localDesign';
import {draftLocalPattern} from '../src/local/construction';
import {placement,prepareAssembly} from '../src/engineering/sewnSurface';

test('cloth work coalesces requests, starts its solver clock on acknowledgement, and terminates only on the last cancellation',async t=>{
 const instances:Fake[]=[];
 class Fake {
   stopped=false;
   onmessage?:(event:{data:unknown})=>void;
   constructor(){instances.push(this)}
   postMessage(){this.onmessage?.({data:{phase:'solving'}})}
   terminate(){this.stopped=true}
 }
 const original=globalThis.Worker;
 t.after(()=>{globalThis.Worker=original});
 globalThis.Worker=Fake as unknown as typeof Worker;
 const p=draftLocalPattern(localDesign('Maxi skirt'));
 const a=new AbortController(),b=new AbortController();
 const first=prepareAssembly(p,a.signal),second=prepareAssembly(p,b.signal);
 assert.equal(instances.length,1);
 a.abort();
 await assert.rejects(first,/abort/i);
 assert.equal(instances[0].stopped,false);
 b.abort();
 await assert.rejects(second,/abort/i);
 assert.equal(instances[0].stopped,true);
 const again=prepareAssembly(p);
 assert.equal(instances.length,2);
 instances[0].onmessage!({data:{error:'superseded solve'}});
 instances[1].onmessage!({data:{error:'verified worker reply'}});
 await again;
 assert.equal(placement(p).error,'verified worker reply');
 assert.equal(instances[1].stopped,true);
});
