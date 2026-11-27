import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatLength, singleLength } from '../src/local/intakeDimensions';
import { instructionAtLevel, skillLevels } from '../src/local/skillGuide';

test('inches, centimetres and older millimetre projects share the same real length', () => {
  for (const unit of ['cm', 'in', 'mm'] as const) {
    assert.equal(singleLength(formatLength(254, unit), unit), 254);
  }
  assert.equal(singleLength('2 1/2 in', 'cm'), 63.5);
  assert.equal(singleLength('2.5', 'cm'), 25);
});

test('the guide keeps measurements, explains terms in place and supports workroom shorthand', () => {
  const source =
    'With right sides together, baste at a 10 mm seam allowance. Press the seam allowance to one side.';
  const beginner = instructionAtLevel(source, 'Attach the facing', 1);
  const advanced = instructionAtLevel(source, 'Attach the facing', 10);
  assert.equal(new Set(skillLevels).size, 10);
  assert.ok(beginner.includes('baste (use long temporary stitches)'));
  assert.equal(beginner.match(/fabric left between/g)?.length, 1);
  assert.ok(beginner.includes('10 mm'));
  assert.ok(advanced.includes('RST'));
  assert.ok(advanced.includes('10 mm SA'));
  assert.ok(advanced.includes('Press'));
  assert.equal(
    instructionAtLevel('Ease the corners out.', 'Turn', 1).includes('extra length'),
    false,
  );
});
