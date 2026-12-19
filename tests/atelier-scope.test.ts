import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readLocks} from '../src/ai/client';

test('a proprietary fitting and its dimensions belong to the attachment, never to the whole object',()=>{
 for (const part of ['plug','spare connector','queue-release coupling','tiny brass base plate']){
   assert.deepEqual(readLocks('The rest is 240 mm wide. Its '+part+' is 17 mm wide and 6 mm high.'),{width:240});
   assert.deepEqual(readLocks('A curved textile cradle. Its '+part+' measures 11 mm wide.'),{});
 }
 assert.deepEqual(readLocks('A quilted satchel. The 17 mm wide USB-C plug slides out.'),{});
 assert.deepEqual(readLocks('A fitted sleeve. The USB-C plug is 17 mm wide.'),{});
});
test('a stated overall measurement and explicit axis still win',()=>{
 assert.deepEqual(readLocks('A quilted object. Its finished width is 44 cm.'),{width:440});
 assert.deepEqual(readLocks('Its outside is 33 cm wide overall.'),{width:330});
 assert.deepEqual(readLocks('My cable case is 300 mm wide.'),{width:300});
 assert.throws(()=>readLocks('A sculpture 17 mm wide overall.'),/between/);
});
