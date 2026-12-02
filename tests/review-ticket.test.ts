import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {proposalSchema} from '../src/ai/protocol';
import {reconcilePlushSilhouette} from '../src/ai/compile';
import {reviewHash,reviewOwner} from '../worker/reviewTicket';

test('authenticated review tickets survive the exact key order change between a reconstructed proposal and browser schema parsing',async()=>{
  const plan=proposalSchema.parse(JSON.parse(readFileSync('tests/fixtures/claude-upright-plush.json','utf8')));
  if(plan.shape.kind!=='surface')throw Error();
  for(const limb of plan.shape.limbs){delete limb.shoulderMm;limb.curlPlane='flat';}
  const locks={height:plan.dimensions.height};
  reconcilePlushSilhouette(plan,{broadRoundBody:true,thickLimbs:true,inwardLimbTips:true},locks,'A broad round plush with thick arms curled back toward itself.');
  const returned=proposalSchema.parse(JSON.parse(JSON.stringify(plan)));
  assert.notEqual(JSON.stringify(plan),JSON.stringify(returned));
  assert.deepEqual(plan,returned);
  const expected=await reviewHash(plan,locks);
  assert.equal(await reviewHash(returned,locks),expected);
  assert.notEqual(await reviewHash(returned,{}),expected);
  if(returned.shape.kind!=='surface')throw Error();
  returned.shape.limbs.reverse();
  assert.notEqual(await reviewHash(returned,locks),expected);
});

test('private tickets follow the authenticated credential across networks; origin, provider, credential and anonymous network scopes remain isolated',async()=>{
  const host='https://studio.example',service='anthropic';
  const bound=await reviewOwner(host,service,'net1','pass1');
  assert.equal(await reviewOwner(host,service,'net2','pass1'),bound);
  assert.notEqual(await reviewOwner(host,service,'net2','pass2'),bound);
  assert.notEqual(await reviewOwner('https://other.example',service,'net1','pass1'),bound);
  assert.notEqual(await reviewOwner(host,'openai','net1','pass1'),bound);
  assert.throws(()=>reviewOwner(host,service,'net2'),/authenticated/);
  const publicOwner=await reviewOwner(host,'cloudflare','net1');
  assert.notEqual(await reviewOwner(host,'cloudflare','net2'),publicOwner);
});
