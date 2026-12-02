import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recipeInfo } from '../src/local/recipeInfo';
import { catalogDesigns } from '../src/local/catalogInfo';
import { processLocalIntake } from '../src/local/intake';
import { nextLocalQuizStep, validateQuizAnswer } from '../src/local/intakeQuiz';
import type { ConfirmedDraftSpec, QuizHistoryEntry } from '../src/types/pattern';

const intake = (userText: string, previousSpec?: ConfirmedDraftSpec) =>
  processLocalIntake({ userText, previousSpec, history: [], unitSystem: 'in', rejectionCount: 0 });
test('mixed units, geometry options and conversational refinements survive intake', async () => {
  const first = (
    await intake(
      'Boxed tote 12 x 15 x 4 in, blue waxed canvas, lined with pocket, strap length 70 cm, ½ inch seam allowance',
    )
  ).confirmedSpec!;
  assert.deepEqual(first.scaleMm, { width: 304.8, height: 381, depth: 101.6 });
  assert.equal(first.options?.strapLengthMm, 700);
  assert.equal(first.fabricType, 'waxed canvas');
  assert.equal(first.primaryColor, 'blue');
  assert.equal(first.seamAllowanceMm, 12.7);
  assert.deepEqual(first.features?.sort(), ['lining', 'pocket']);
  const later = (await intake('Make it 420 mm high, no lining', first)).confirmedSpec!;
  assert.equal(later.scaleMm.height, 420);
  assert.equal(later.scaleMm.width, 304.8);
  assert.equal(later.options?.strapLengthMm, 700);
  assert.deepEqual(later.features, ['pocket']);
  const unsupported = await intake('Make a red wedding dress in size 8', first);
  assert.equal(unsupported.confirmedSpec, undefined);
  assert.equal((await intake('a pleated skirt', first)).confirmedSpec, undefined);
  assert.equal((await intake('an octopus costume')).confirmedSpec, undefined);
});

test('the physical scale of a shark is converted to its native construction option', async () => {
  const spec = (await intake('A shark plush, 50 cm long')).confirmedSpec!;
  assert.equal(spec.constructionId, 'hi');
  assert.equal(spec.options?.size, 50);
});

test('soft toy counts, photos and measured clothing retain their meanings', async () => {
  const octopus = (await intake('14-inch octopus with six tentacles')).confirmedSpec!;
  assert.equal(octopus.constructionId, 'components');
  assert.equal(octopus.scaleMm.height, 355.6);
  assert.equal(octopus.intent?.kind==='plush-shell' && octopus.intent.arms, 6);
  const skirt = (await intake('Gathered skirt, 28 in waist, hip 38 in and length 22 in'))
    .confirmedSpec!;
  assert.deepEqual(skirt.measurements, { waist: 711.2, hip: 965.2 });
  const photo = await processLocalIntake({
    userText: '',
    imageBase64: 'invalid',
    imageMimeType: 'image/tiff',
    unitSystem: 'mm',
    rejectionCount: 0,
    history: [],
    previousSpec: skirt,
  });
  assert.equal(photo.confirmedSpec, undefined);
  assert.match(photo.assistantReply, /format/);
  const attached = await processLocalIntake({
    userText: 'a tote 380 mm high',
    imageBase64: 'invalid',
    imageMimeType: 'image/tiff',
    unitSystem: 'mm',
    rejectionCount: 0,
    history: [],
  });
  assert.equal(attached.confirmedSpec?.sourceType, 'image');
  assert.equal(attached.confirmedSpec?.scaleMm.height, 380);
});

test('every listed construction has a complete, navigable quiz', () => {
  const visited = new Set<string>();
  const quiz = (history: QuizHistoryEntry[]) => ({
    history,
    unitSystem: 'mm' as const,
    proficiencyLevel: 3,
  });
  for (const family of nextLocalQuizStep(quiz([])).options) {
    const familyAnswer = { step: 1, question: 'Family', answer: family.label };
    for (const design of nextLocalQuizStep(quiz([familyAnswer])).options) {
      const history: QuizHistoryEntry[] = [
        familyAnswer,
        { step: 2, question: 'Construction', answer: design.label },
      ];
      for (let i = 3; i <= 10; i++) {
        const params = quiz(history),
          q = nextLocalQuizStep(params);
        assert.equal(q.step, i);
        assert.ok(q.options.length);
        const answer = q.options[0].label;
        assert.equal(validateQuizAnswer(params, answer), undefined, design.label + ' ' + answer);
        history.push({ step: i, question: q.question, answer });
      }
      const confirmed = nextLocalQuizStep(quiz(history)).synthesizedSpec!;
      assert.equal(confirmed.sourceType, 'quiz');
      assert.ok(confirmed.constructionId);
      assert.ok(!visited.has(confirmed.constructionId!));
      visited.add(confirmed.constructionId!);
    }
  }
  assert.deepEqual(visited, new Set([...recipeInfo,...catalogDesigns, { id: 'components' }].map(d=>d.id)));
});

test('a change to an authored project preserves its panels and seam plan', async () => {
  const base = (await intake('Custom pieces')).confirmedSpec!;
  base.customPieces = [{ name: 'Tab', shape: 'rectangle', width: 60, height: 30, count: 2 }];
  base.panelJoins = [{ a: 0, edgeA: 0, b: 0, edgeB: 2 }];
  base.objectName = 'Instrument cover';
  const revised = (await intake('Use navy canvas', base)).confirmedSpec!;
  assert.equal(revised.objectName, base.objectName);
  assert.deepEqual(revised.customPieces, base.customPieces);
  assert.deepEqual(revised.panelJoins, base.panelJoins);
});

test('rejecting an object or starting a new photo never reuses the rejected recipe', async () => {
  const old = (await intake('Backpack')).confirmedSpec!;
  const instead = (await intake('No, not a backpack, a tote.', old)).confirmedSpec!;
  assert.equal(instead.constructionId, 'tote');
  const edited = (await intake('14-inch octopus with 1 cm seam allowance')).confirmedSpec!;
  assert.equal(edited.scaleMm.height, 355.6);
  assert.equal(edited.seamAllowanceMm, 10);
  const image = await processLocalIntake({
    userText: '18 inches tall',
    imageBase64: 'invalid',
    imageMimeType: 'image/tiff',
    unitSystem: 'in',
    rejectionCount: 0,
    history: [],
    previousSpec: old,
  });
  assert.equal(image.confirmedSpec, undefined);
});

test('photo color voting excludes a plain background and transparent pixels', async () => {
  const { suggestPhotoColor } = await import('../src/local/photoColor');
  const width = 48,
    height = 48;
  const image = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const object = x > 11 && x < 35 && y > 15 && y < 35;
      image.set(object ? [29, 151, 155, 255] : [244, 244, 242, 255], (y * width + x) * 4);
    }
  assert.equal(suggestPhotoColor(image, width, height), 'teal');
  for (let i = 0; i < image.length; i += 4) if (image[i] === 244) image[i + 3] = 0;
  assert.equal(suggestPhotoColor(image, width, height), 'teal');
  image.fill(0);
  assert.equal(suggestPhotoColor(image, width, height), undefined);
});

test('photo confirmation carries only the last photo hint and honors a typed override', async () => {
  const history = [
    {
      id: 'hint',
      role: 'assistant' as const,
      text: 'Choose a construction',
      timestamp: 'now',
      photoHint: { color: 'teal', suggestions: ['Boxed tote bag', 'Backpack'] },
    },
  ];
  const confirm = (userText: string) =>
    processLocalIntake({ userText, unitSystem: 'mm', rejectionCount: 0, history });
  const selected = (await confirm('The first one')).confirmedSpec!;
  assert.equal(selected.constructionId, 'tote');
  assert.equal(selected.primaryColor, 'teal');
  assert.equal(selected.sourceType, 'image');
  assert.equal((await confirm('A red backpack')).confirmedSpec?.primaryColor, 'red');
  assert.equal((await confirm('yes')).confirmedSpec, undefined);
  const later = await processLocalIntake({
    userText: 'a backpack',
    unitSystem: 'mm',
    rejectionCount: 0,
    history: [
      ...history,
      { id: 'later', role: 'assistant', text: 'Another turn', timestamp: 'now' },
    ],
  });
  assert.equal(later.confirmedSpec?.primaryColor, 'Natural');
});

test('a single toy dimension preserves the proposed silhouette only for a new draft', async () => {
  const result = (await intake('an octopus 400 mm tall')).confirmedSpec!;
  assert.equal(result.scaleMm.height, 400);
  const smaller = (await intake('an octopus 300 mm tall')).confirmedSpec!;
  assert.equal(result.scaleMm.width / smaller.scaleMm.width, 4/3);
  assert.ok(result.scaleMm.depth && smaller.scaleMm.depth);
  assert.equal(result.scaleMm.depth / smaller.scaleMm.depth, 4/3);
  assert.ok(result.scaleMm.width > result.scaleMm.height);
  const custom = (await intake('an octopus 300 mm wide and 400 mm tall')).confirmedSpec!;
  assert.equal(custom.scaleMm.width, 300);
  assert.equal(custom.scaleMm.height, 400);
  const edited = (await intake('height 500 mm', custom)).confirmedSpec!;
  assert.deepEqual(edited.scaleMm, { width: 300, depth: custom.scaleMm.depth, height: 500 });
});

test('offline photo intake asks for details rather than guessing a construction', async () => {
  const { describeReferencePhoto } = await import('../src/local/intakePhoto');
  const original = globalThis.Image;
  class ReadableImage { src = ''; async decode() {} }
  Object.assign(globalThis,{Image:ReadableImage});
  try {
    const result = await describeReferencePhoto('AA==','image/jpeg');
    assert.deepEqual(result.suggestions,[]);
    assert.equal(result.readable,true);
    assert.match(result.description,/Describe the object/);
  } finally {
    Object.assign(globalThis,{Image:original});
  }
});
