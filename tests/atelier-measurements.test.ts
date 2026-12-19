import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLocks } from '../src/ai/client';
import { dimensionsInText, namedLength, singleLength } from '../src/local/intakeDimensions';

test('a mixed fraction locks the entire sewing measurement in either order', () => {
  for (const text of [
    'The toy should be 12 1/2 inches tall',
    'Make a 12-1/2-inch-tall sculpture',
    'Height: 12½″',
    'Height to 12 1 / 2"',
    '12 1⁄2 inches from base to crown',
    'From its bottom to its top is 12 1/2 inches',
  ]) assert.deepEqual(readLocks(text), {height: 317.5}, text);
  assert.deepEqual(readLocks('12⅜″ wide, 9 5/8 inches tall and depth 3¼ cm'),
    {width:314.325, height:244.475, depth:32.5});
  assert.deepEqual(readLocks('Height: ⅞ inch'), {height:22.225});
});

test('part dimensions and approximate fractional measurements do not override the body', () => {
  assert.deepEqual(readLocks('Approximately 12½ inches high'), {});
  assert.deepEqual(readLocks('Make a pouch 6 1/2 inches high with a 1/2 inch wide strap.'), {height:165.1});
  assert.deepEqual(readLocks('Between 8 and 10¾ inches from its base to its crown.'), {});
});

test('out-of-range and malformed fractions cannot lock the denominator as a size', () => {
  assert.throws(() => readLocks('A 1/2 inch wide strip'), /20 and 1,800/);
  assert.throws(() => readLocks('A 1/0 inch wide panel'), /fraction/);
  assert.throws(() => readLocks('Height: 10 0/0 inches'), /fraction/);
});

test('on-device lengths and locked measurements agree for mixed fractions', () => {
  for (const measurement of ['12 1/2', '12-1/2', '12½', '12 1 / 2']) {
    const text = measurement + ' inches high';
    assert.deepEqual(dimensionsInText(text,'cm'), readLocks(text));
    assert.equal(singleLength(measurement+' in','mm'), 317.5);
    assert.equal(namedLength('Bust '+measurement+' in','bust','mm'), 317.5);
  }
});

test('Transcribed number words preserve explicit sizes through the same dimension parser',()=>{
  const spoken='Make an octopus plush with extra arms and a green underside. Make the finished height twelve inches.';
  assert.deepEqual(readLocks(spoken),{height:304.8});
  assert.deepEqual(readLocks('Width two hundred and forty millimeters, height fourteen point five centimeters'),{width:240,height:145});
  assert.deepEqual(readLocks('Approximately twelve inches high'),{});
  assert.deepEqual(readLocks('Between ten and twelve inches tall'),{});
  assert.equal(namedLength('Sleeve twenty-three and a half inches','sleeve','mm'),596.9);
  assert.deepEqual(readLocks('Height twelve inches with two pockets, each six inches wide.'),{height:304.8});
});
