import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startsNewDesign} from '../src/ai/client';
import {referenceMemory,outlinePenalty} from '../src/engineering/reference';

const a='Reference 1 (front) · estimated W/H 1, left/right % at eighths 0–100, 0–100, 0–100, 0–100, 0–100, 0–100, 0–100';
const b='Reference 1 (front) · estimated W/H 1, left/right % at eighths 38–62, 25–75, 12–88, 0–100, 12–88, 25–75, 38–62';
const side='Reference 2 (side) · estimated W/H 1.4';
const box=[{x:0,y:0},{x:1,y:0},{x:1,y:1},{x:0,y:1}];
const angled=[{x:.5,y:0},{x:1,y:.5},{x:.5,y:1},{x:0,y:.5}];
test('equally sized silhouettes rank by the current front crop independently of color, scale or earlier turns',()=>{
 const update=referenceMemory([a,side],[b],Array.from({length:10},(_,i)=>'Cue '+i));
 assert.equal(update.length,8);
 assert.ok(update.includes(side)&&update.includes(b)&&!update.includes(a));
 assert.ok(outlinePenalty([a],box)<outlinePenalty([a],angled));
 assert.ok(outlinePenalty(update,box)>outlinePenalty(update,angled));
 assert.equal(outlinePenalty([a,b],angled),outlinePenalty([b],angled.map(p=>({x:p.x*83+17,y:p.y*83+66}))));
 const unknown=referenceMemory(update,['Reference 1 (front) · outline uncertain.'],[a]);
 assert.equal(outlinePenalty(unknown,box),0);
 assert.equal(outlinePenalty(unknown,angled),0);
 assert.ok(!unknown.includes(a));
});
test('explicit project switches clear unrelated measurements even for unnamed objects, part changes do not',()=>{
 for(const request of ['Next start a turtle','Next start a plush building from this angled photo','Now begin a pleated stargazer','Start a new project'])
  assert.equal(startsNewDesign(request,'Hand sewn spiral'),true,request);
 for(const request of ['Start a longer version','Begin a lining','Now start a pocket for this one','Start a back welt pocket','Make the arms rounder'])
  assert.equal(startsNewDesign(request,'Asymmetric bag'),false,request);
});

import {readLocks} from '../src/ai/client';
test('a finished height after an appendage list belongs to the project and does not hijack an individual length',()=>{
 assert.deepEqual(readLocks('Make a round toy with eight arms, 12 inches tall.'),{height:304.8});
 assert.deepEqual(readLocks('A sculpture with 3 embroidered wings, height 450 mm.'),{height:450});
 assert.deepEqual(readLocks('A figure with four legs, 15 cm tall each.'),{});
 assert.deepEqual(readLocks('A round toy with eight arms 12 inches tall.'),{});
 assert.deepEqual(readLocks('A toy with eight arms, 12 inches wide.'),{});
});
