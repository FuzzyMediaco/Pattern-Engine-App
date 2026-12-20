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

test('a measurement on a named cut does not become an axis of the assembled project',()=>{
  assert.deepEqual(readLocks('Two panels share a 240 mm width. The top rectangle is 80 mm tall.'),{width:240});
  for(const text of [
    'Make the top band 115 mm tall and leave the other pieces alone.',
    'The lower piece is 80 mm high and 105 mm wide.',
    'Set the upper quilted cotton panel height to 10½ inches.',
    'The first section should be 120 mm wide, the second panel 65 mm wide.',
    'A 15 mm wide side strip and a 9 mm deep inner insert.',
    'Sew the bottom 12 mm high band to the lower edge.',
    'Use 6 cm from left to right on each end piece.',
    'The left-hand panel is 75 mm wide.',
    'Height 8 cm on the back panel.',
  ])assert.deepEqual(readLocks(text),{},text);
});

test('standalone cuts and actual outside dimensions still lock in both word orders',()=>{
  for(const noun of ['band','rectangle','panel','piece','section','block','tab','strip']){
    assert.deepEqual(readLocks('A '+noun+' 100 mm wide and 32 cm high.'),{width:100,height:320},noun);
    assert.deepEqual(readLocks('Make a 100 mm wide '+noun+'.'),{width:100},noun);
  }
  for(const text of [
    'The top rectangle is 8 cm tall. The assembly is 270 mm tall.',
    'Keep the upper band 90 mm high and the assembled height 27 cm.',
    'The lower panel is 125 mm high, the whole design is 270 mm tall.',
    'The bottom section is 120 mm high. The finished project is 27 cm tall.',
    'Make the front panel 270 mm high overall.',
    'Overall height 270 mm with a 90 mm high top piece.',
    'A single panel from bottom to top is 270 mm.',
    'The straight left side is 27 cm high.',
  ])assert.deepEqual(readLocks(text),{height:270},text);
  assert.deepEqual(readLocks('The base is 240 mm wide. Left to right 24 cm. Front to back 60 mm.'),{width:240,depth:60});
  assert.throws(()=>readLocks('A 12 mm wide band.'),/between/);
});

test('an attachment inside the subject does not steal measurements from the main verb',()=>{
  assert.deepEqual(readLocks('A cover with two side panels measures 35 cm wide and 20 cm tall.'),{width:350,height:200});
  assert.deepEqual(readLocks('The hanging with a top band is 240 mm tall.'),{height:240});
  assert.deepEqual(readLocks('The hanging has a top band that is 80 mm tall.'),{});
  assert.deepEqual(readLocks('A cover with two side panels 35 cm high.'),{});
  assert.deepEqual(readLocks('The front panel with a top band is 240 mm high.'),{});
});

test('refer back to a newly named addition across sentences without locking the entire project',()=>{
  for (const part of ['loop','quill catcher','spiral glide','flat kite-runner']){
    const add='Add a fabric '+part+' on the outside. Catch both ends in a seam. ';
    assert.deepEqual(readLocks(add+'The '+part+' should be 2 cm tall with 5 cm between stitches.'),{});
    assert.deepEqual(readLocks(add+'The '+part+' is 13 mm high and 8 mm wide.'),{});
    assert.deepEqual(readLocks(add+'Make the '+part+' 30 mm wide and the whole project 42 cm tall.'),{height:420});
    assert.deepEqual(readLocks(add+'The assembled piece should be 90 mm high.'),{height:90});
  }
  assert.deepEqual(readLocks('Add a second holder. Make the whole assembly 11 cm tall.'),{height:110});
  assert.deepEqual(readLocks('Fit a scarf. The scarf should be 44 cm wide.'),{width:440});
  assert.deepEqual(readLocks('The spiral glide should be 54 mm wide.'),{width:54});
  assert.deepEqual(readLocks('Add a pocket to the tool roll. The roll is 20 cm high.'),{height:200});
  assert.deepEqual(readLocks('Attach a sky runner. The runner is 4 cm wide. Now set the finished height to 32 cm.'),{height:320});
});
