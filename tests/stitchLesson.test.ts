import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { traced } from '../src/atelier/LessonScene';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import { guideIdentity } from '../src/local/sewingGuide';
import { windowIds, windowTitles } from '../src/stitch/jacketWindow';
import {
  canTeach,
  changeLesson,
  includesPiece,
  lessons,
  loadLessons,
  resolveLessons,
  saveLessons,
} from '../src/stitch/lesson';

const store = new Map<string, string>();
Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
Object.defineProperty(globalThis, 'localStorage', {
  value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
  configurable: true,
});
const pattern = draftLocalPattern(
  localDesign('A tan canvas bomber jacket with a corduroy collar, silk lining and an inner zipper pocket'),
);
const list = lessons(pattern);
const stages = windowTitles.map((_, i) => list.findIndex((l) => l.windowIndex === i));
const [support, box, clip, turn, zip, close] = stages;

test('the entire sequence is reachable, ordered, and protects the right-hand lining', () => {
  assert.equal(list.length, pattern.techPack.assemblySteps.length);
  assert.equal(new Set(list.map((l) => l.id)).size, list.length);
  assert.deepEqual(
    stages.map((i) => list[i].title),
    windowTitles,
  );
  for (const n of stages) {
    assert.ok(includesPiece(list[n], windowIds.lining, 0));
    assert.equal(includesPiece(list[n], windowIds.lining, 1), false);
  }
  let s = resolveLessons(list, '', []);
  for (const n of [box, clip, turn, zip, close]) {
    s = changeLesson(list, s, n, 'toggle');
    assert.deepEqual(s.completed, []);
  }
  s = changeLesson(list, s, support, 'toggle');
  s = changeLesson(list, s, box, 'toggle');
  assert.equal(canTeach(list[clip], s), false);
  s = changeLesson(list, s, clip, 'inspect');
  assert.equal(canTeach(list[clip], s), true);
  assert.equal(canTeach(list[turn], s), false);
  for (const n of [clip, turn, zip, close]) s = changeLesson(list, s, n, 'toggle');
  assert.deepEqual(s.completed, stages);
  const revise = changeLesson(list, s, box, 'toggle');
  assert.deepEqual(revise.completed, [support]);
  assert.deepEqual(revise.inspected, []);
});

test('legacy checks import only for the same edition and cannot bypass the slit check', () => {
  store.clear();
  store.set(guideIdentity(pattern, 'one'), JSON.stringify({ index: clip, completed: stages }));
  const s = loadLessons(pattern, 'one');
  assert.deepEqual(s.completed, [support, box]);
  assert.equal(canTeach(list[clip], s), false);
  const done = changeLesson(list, changeLesson(list, s, clip, 'inspect'), clip, 'toggle');
  assert.ok(saveLessons(pattern, 'one', done));
  assert.deepEqual(loadLessons(pattern, 'one'), done);
  assert.deepEqual(loadLessons(pattern, 'two').completed, []);
  assert.deepEqual(loadLessons(pattern, null).completed, []);
  assert.equal(saveLessons(pattern, null, done), false);
});

test('instruction identity follows the work through import, insertion, skill changes and revisions', () => {
  const ids = list.map((l) => l.id);
  const copy = readProjectJson(JSON.stringify(pattern));
  assert.deepEqual(
    lessons(copy).map((l) => l.id),
    ids,
  );
  copy.techPack.assemblySteps.unshift({ ...copy.techPack.assemblySteps[0], title: 'Prepare the machine' });
  for (const step of copy.techPack.assemblySteps) {
    step.sourceInstruction ??= step.instruction;
    step.instruction += ' Extra introductory detail.';
  }
  const shifted = resolveLessons(lessons(copy), list[clip].id, ids, [list[clip].id]);
  assert.equal(shifted.index, clip + 1);
  assert.ok(shifted.completed.includes(clip + 1));
  assert.ok(!shifted.completed.includes(0));
  const revision = draftLocalPattern(
    localDesign(
      'Make the inside pocket opening half an inch shorter. Keep the rest of the jacket.',
      pattern.draftSpec,
    ),
  );
  const changed = lessons(revision);
  assert.ok(!changed.some((l) => l.id === list[clip].id));
  const shoulders = list.find((l) => l.title === 'Join the shell shoulders')!;
  assert.ok(changed.some((l) => l.id === shoulders.id));
});

test('a removed dependency stays blocked and the walk follows arc length around a corner', () => {
  const missing = lessons({
    ...pattern,
    techPack: {
      ...pattern.techPack,
      assemblySteps: pattern.techPack.assemblySteps.filter((s) => s.title !== windowTitles[1]),
    },
  });
  const item = missing.find((l) => l.windowIndex === 2)!;
  assert.equal(canTeach(item, { checked: missing.map((l) => l.id), inspected: [item.id] }), false);
  const line = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 9 },
  ];
  assert.deepEqual(traced(line, 0.5).at(-1), { x: 1, y: 4 });
  assert.deepEqual(traced(line, 1), line);
  assert.deepEqual(traced(line, 0).at(-1), line[0]);
});

test('each carry opening needs its own intact facing, stitched box and inspection', () => {
  const bag = draftLocalPattern(
    localDesign(
      'A backpack with a removable USB-C cable sleeve and an insulated bottle pocket and a wipes pocket',
      undefined,
      'mm',
    ),
  );
  const carry = lessons(bag);
  const cuts = carry.filter((l) => l.inspectFaces);
  assert.equal(cuts.length, 2);
  for (const item of cuts) {
    assert.ok(item.requires.length > 0 && item.requires.every((id) => carry.some((l) => l.id === id)));
    assert.equal(canTeach(item, { checked: item.requires, inspected: [] }), false);
    assert.equal(canTeach(item, { checked: item.requires, inspected: [item.id] }), true);
    assert.equal(canTeach(item, { checked: item.requires.slice(0, -1), inspected: [item.id] }), false);
  }
});
