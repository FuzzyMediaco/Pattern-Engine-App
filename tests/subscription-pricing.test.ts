import assert from 'node:assert/strict';
import test from 'node:test';
import {findPlan,plans} from '../src/ai/plans';

test('all six offers keep at least half the paid price after fully consuming the AI allowance',()=>{
  const expected=[
    ['claude-maker','anthropic',1199,599],['claude-studio','anthropic',2999,1499],['claude-pro','anthropic',9999,4999],
    ['openai-maker','openai',999,499],['openai-studio','openai',2499,1249],['openai-pro','openai',7999,3999],
  ];
  assert.deepEqual(plans.map(p=>[p.id,p.provider,p.chargeCents,p.allowanceCents]),expected);
  for(const plan of plans){
    assert.equal(findPlan(plan.id),plan);
    assert.ok(Number.isSafeInteger(plan.chargeCents) && plan.chargeCents>0);
    assert.ok(Number.isSafeInteger(plan.allowanceCents) && plan.allowanceCents>0);
    assert.ok(2*plan.allowanceCents<=plan.chargeCents);
  }
  assert.equal(findPlan('free-enterprise'),undefined);
  assert.equal(findPlan(''),undefined);
});
