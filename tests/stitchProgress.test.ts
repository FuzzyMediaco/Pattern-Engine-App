import test from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { draftLocalPattern } from '../src/local/construction';
import { readProjectJson } from '../src/local/libraryFormat';
import {
  pocketAdvice,
  pocketChoices,
  portableProject,
  resumeImported,
  windowConflict,
  workReview,
} from '../src/stitch/continuity';
import { windowIds } from '../src/stitch/jacketWindow';
import { loadLessons } from '../src/stitch/lesson';
import { physical, updatePhysical, impact, reportPocket } from '../src/stitch/progress';
import { journeySchema, type PocketState } from '../src/stitch/record';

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
const base = draftLocalPattern(
  localDesign('A tan canvas bomber jacket with corduroy collar, silk lining and inside zip pocket'),
);
base.atelier = {
  version: 1,
  project: crypto.randomUUID(),
  source: 'device',
  observations: [],
  assumptions: [],
  repairs: [],
  locks: {},
  turns: [],
};
const altered = draftLocalPattern(
  localDesign(
    'Make the inside pocket opening half an inch shorter. Keep the rest of the jacket.',
    base.draftSpec,
  ),
);
altered.atelier = { ...base.atelier, parent: base.id };
const prompt = 'I’ve already cut the lining. Can we make this pocket smaller?';

test('an ambiguous lining report asks about the slit without inferring any completed work', () => {
  const w = crypto.randomUUID();
  assert.equal(pocketAdvice(base, w, prompt)?.ask, true);
  for (const state of Object.keys(pocketChoices) as PocketState[]) {
    assert.equal(pocketAdvice(base, w, pocketChoices[state], true)?.report, state);
  }
  assert.equal(
    pocketAdvice(base, w, "I haven't cut the lining. Can we make this pocket smaller?"),
    undefined,
  );
  assert.equal(pocketAdvice(base, w, 'Make the patch pocket smaller.'), undefined);
  assert.deepEqual(physical(base, w), []);
  assert.deepEqual(loadLessons(base, w).completed, []);
});
test('an irreversible window follows its copy through a shorter draft, undo and redo', () => {
  const w = crypto.randomUUID();
  assert.ok(reportPocket(base, w, 'slit'));
  assert.ok(updatePhysical(base, windowIds.lining, 1, 'marked', w));
  assert.match(pocketAdvice(base, w, prompt)!.reply, /cannot shrink/);
  assert.match(pocketAdvice(base, w, 'Shorten the window without recutting')!.reply, /cannot shrink/);
  assert.match(windowConflict(base, altered, w, 'Update my fit')!, /cannot shrink/);
  assert.equal(windowConflict(base, altered, w, 'Shorten the window on a fresh lining'), undefined);
  assert.equal(reportPocket(base, w, 'panel'), false);
  assert.equal(reportPocket(altered, w, 'slit'), false);
  assert.equal(impact(base, w).filter((r) => r.changed).length, 0);
  const affected = impact(altered, w).filter((r) => r.changed);
  assert.deepEqual(
    affected.map((r) => r.copy),
    [0],
  );
  assert.match(affected[0].advice, /146\.05 → 133\.35/);
  assert.match(workReview(altered, w), /copy 1/);
  assert.equal(impact(base, w).filter((r) => r.changed).length, 0);
  assert.equal(impact(altered, w)[0].opening, 'slit');
  assert.deepEqual(loadLessons(base, w).checked, []);
});
test('a cut silhouette can take revised marks, a sewn box calls for a sample', () => {
  const w = crypto.randomUUID();
  assert.ok(reportPocket(base, w, 'panel'));
  assert.equal(windowConflict(base, altered, w, 'Update my fit'), undefined);
  assert.ok(reportPocket(base, w, 'boxed'));
  assert.match(windowConflict(base, altered, w, 'Update my fit')!, /unpicking/);
  assert.match(pocketAdvice(base, w, 'Make this opening smaller')!.reply, /needle holes/);
});
test('portable progress stays private and never resurrects a cleared cut or bypasses prerequisites', () => {
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  assert.ok(reportPocket(base, a, 'slit'));
  const portable = readProjectJson(JSON.stringify(portableProject(base, a)));
  assert.deepEqual(physical(base, b), []);
  assert.deepEqual(physical(base, undefined), []);
  assert.deepEqual(physical(base, null), []);
  assert.equal(resumeImported(portable, null), false);
  assert.ok(resumeImported(portable, b));
  assert.equal(physical(base, b)[0].opening, 'slit');
  assert.equal(impact(portable, b)[0].changed, false);
  assert.ok(updatePhysical(base, windowIds.lining, 0, 'clear', b));
  assert.equal(resumeImported(portable, b), false);
  assert.deepEqual(physical(base, b), []);
  assert.equal(physical(base, a).length, 1);
  assert.deepEqual(loadLessons(base, b).completed, []);
  assert.equal(
    journeySchema.safeParse({
      ...portable.work,
      pieces: [...portable.work!.pieces, ...portable.work!.pieces],
    }).success,
    false,
  );
});
test('corrupt and invalid progress cannot overwrite an earlier record', () => {
  const w = crypto.randomUUID();
  assert.equal(updatePhysical(base, windowIds.lining, 2, 'cut', w), false);
  assert.ok(reportPocket(base, w, 'boxed'));
  const key = [...store.keys()].find((k) => k.includes(w))!;
  store.set(key, 'broken');
  assert.equal(reportPocket(base, w, 'slit'), false);
  assert.equal(store.get(key), 'broken');
  assert.match(workReview(base, w), /unavailable/);
});

test('replacement hardware never grants permission to recut the lining or forget a slit',()=>{
 const w=crypto.randomUUID();
 const first='I already cut the pocket slit and have a replacement zipper. Shorten the pocket opening by 10 mm.';
 assert.equal(pocketAdvice(base,w,first)?.report,'slit');
 assert.ok(reportPocket(base,w,'slit'));
 const hardware='Shorten the pocket opening by 10 mm for the replacement zipper.';
 assert.match(pocketAdvice(base,w,hardware)!.reply,/cannot shrink/);
 assert.match(windowConflict(base,altered,w,hardware)!,/cannot shrink/);
 assert.equal(windowConflict(base,altered,w,'Shorten the opening on a replacement left lining.'),undefined);
});
