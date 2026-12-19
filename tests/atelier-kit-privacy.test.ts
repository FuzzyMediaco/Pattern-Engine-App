import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicGuideText} from '../src/stitch/kitPrivacy';
import {localDesign} from '../src/atelier/localDesign';

test('a shareable guide omits personal fitting summaries but preserves subsequent sewing directions',()=>{
  const spec=localDesign('Lined bomber jacket. Chest 48 inches, waist 40 inches.',undefined,'in');
  const personal=spec.additionalNotes!;
  assert.match(personal,/bust\/chest 1219.2, waist 1016/);
  const instructions=' Stitch at 10 mm. Use the 145 mm facing.';
  const clean=publicGuideText(personal+instructions,spec);
  assert.doesNotMatch(clean,/1219|1016|block [AB]|bust\/chest/);
  assert.ok(clean.endsWith(instructions));
  assert.equal(spec.additionalNotes,personal);
  assert.equal(publicGuideText(clean,spec),clean);
});

test('a saved fitting step with no spec cannot disclose the original body list, arc or palm',()=>{
  const text='Fit a toile using entered measurements and remaining values from block A: bust/chest 928.5, waist 788, hip 933.7 mm. Front bust arc 487.2 mm before ease. The entered hand circumference is 234.7 mm. Pin the 178 mm curve.';
  for(const s of [text,text.replace('Fit a toile','Fit a\ntoile'),text.slice(text.indexOf('bust/chest'))]){
    const clean=publicGuideText(s);
    assert.doesNotMatch(clean,/928|788|933|487|234|bust\/chest/);
    assert.ok(clean.endsWith('Pin the 178 mm curve.'));
  }
});
