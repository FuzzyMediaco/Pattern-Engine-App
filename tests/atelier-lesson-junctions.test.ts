import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { localDesign } from '../src/atelier/localDesign';
import { draftLocalPattern } from '../src/local/construction';
import { cuffJunction, tabJunction, cornerStudy } from '../src/atelier/LessonJunctions';
import { cuffPose, pinPresence } from '../src/atelier/LessonLayers';
import { constructionTimeline, copyId, type ConstructionAction } from '../src/stitch/timeline';
import { measurePath, stitchMotion } from '../src/engineering/stitchMotion';

Object.assign(globalThis, {
  DOMParser,
  XMLSerializer,
  document: { implementation: new DOMImplementation() },
});
const draft = (s: string) =>
  draftLocalPattern(
    localDesign('A lined canvas bomber jacket with 45% recovery rib cuffs and waistband. ' + s),
  );
const pattern = draft('Use 43 mm canvas end tabs, a 54 mm waistband and a 65 mm cuff depth.');
const t = constructionTimeline(pattern);
const tabs = t.actions.filter((a) => a.kind === 'pair' && tabJunction(t, a));
const cuffs = t.actions.filter((a) => a.kind === 'pair' && cuffJunction(t, a));
function omit(filter: (a: ConstructionAction) => boolean) {
  return { ...t, actions: t.actions.map((a) => (filter(a) ? { ...a, incomplete: 'missing evidence' } : a)) };
}

test('the folded zipper stack belongs to its own two attached ends and basted segments', () => {
  assert.deepEqual(t.problems, []);
  assert.equal(tabs.length, 2);
  const [left, right] = tabs.map((a) => tabJunction(t, a)!);
  assert.notEqual(copyId(left.tab), copyId(right.tab));
  for (const [i, b] of [left, right].entries()) {
    const a = tabs[i];
    assert.ok(b.joins.every((j) => a.before.joins.has(j)));
    assert.equal(b.width, 43);
    assert.equal(b.depth, b.tab.piece.heightMm / 2);
    assert.ok(!a.before.joins.has(a.join!.id));
    assert.equal(b.tab.copy, b.shell.copy);
    assert.equal(b.shell.copy, b.facing.copy);
    assert.equal(
      tabJunction(
        omit((x) => x.kind === 'fold' && copyId(x.copies[0]) === copyId(b.tab)),
        a,
      ),
      undefined,
    );
    for (const c of [b.tab, b.shell]) {
      assert.equal(
        tabJunction(
          omit((x) => x.kind === 'baste' && !!x.zipTape && copyId(x.copies[0]) === copyId(c)),
          a,
        ),
        undefined,
      );
    }
    for (const j of b.joins)
      assert.equal(
        tabJunction(
          omit((x) => x.join?.id === j),
          a,
        ),
        undefined,
      );
    assert.ok(
      tabJunction(
        omit((x) => x.kind === 'baste' && !!x.zipTape && x.copies[0].copy !== b.tab.copy),
        a,
      ),
    );
  }
});

test('the pivot drill traces two matching measured corners and has no project-side effects', () => {
  for (const a of tabs) {
    const before = [...a.before.joins],
      after = [...a.after.joins];
    const drill = cornerStudy(t, a)!;
    assert.equal(drill.degrees, 90);
    assert.ok(drill.tools.every((tool) => Math.abs(tool.total - 60) < 0.01));
    for (const [i, path] of [drill.first, drill.second].entries()) {
      const p = measurePath(path).at(30),
        q = a.paths[i].at(-1)!;
      assert.ok(Math.hypot(p.x - q.x, p.y - q.y) < 0.01);
    }
    const plan = drill.stitches,
      at = plan.starts[drill.pivot] + plan.cycle * 0.4;
    const poses = [0.2, 0.5, 0.8].map((x) => stitchMotion(plan, at + plan.hold * x));
    assert.ok(poses.every((p) => p.pivot && p.foot > 3 && p.height < 0 && Math.abs(p.distance - 30) < 0.01));
    assert.ok(poses[0].angle < poses[1].angle && poses[1].angle < poses[2].angle);
    assert.deepEqual([...a.before.joins], before);
    assert.deepEqual([...a.after.joins], after);
    assert.equal(
      cornerStudy(
        omit((x) => x.kind === 'sew' && x.copies.some((c) => copyId(c) === copyId(a.copies[1]))),
        a,
      ),
      undefined,
    );
  }
});

test('the two wrist passes bring different sleeve copies to opposite edges of an actual sewn loop', () => {
  assert.equal(cuffs.length, 4);
  const bindings = cuffs.map((a) => cuffJunction(t, a)!);
  const first = bindings.filter((b) => !b.previousEdge),
    second = bindings.filter((b) => b.previousEdge);
  assert.equal(first.length, 2);
  assert.equal(second.length, 2);
  for (const b of second) {
    const initial = first.find((c) => copyId(c.cuff) === copyId(b.cuff))!;
    assert.equal(copyId(b.previousEdge!.copy), copyId(initial.sleeve));
    assert.notEqual(copyId(b.sleeve), copyId(initial.sleeve));
    assert.equal(cuffPose(b, 0, false).circumference, b.width);
    assert.equal(cuffPose(b, 1, false).circumference, b.size);
    assert.equal(cuffPose(b, 1, false).gap, 0);
    assert.deepEqual([...b.marks].sort(), [0, 0.25, 0.5, 0.75]);
    assert.ok(cuffPose(b, 0.6, false).gap > 0);
    for (const mark of b.marks) {
      assert.equal(pinPresence(mark, mark, b.size), 0);
      assert.equal(pinPresence(mark, mark - 6 / b.size, b.size), 0);
      if (mark > 0) assert.equal(pinPresence(mark, 0, b.size), 1);
    }
  }
  assert.equal(
    cuffJunction(
      omit((x) => !!x.loop),
      cuffs[0],
    ),
    undefined,
  );
  assert.equal(
    cuffJunction(
      omit((x) => x.kind === 'pin'),
      cuffs[0],
    ),
    undefined,
  );
  assert.equal(
    cuffJunction(
      omit((x) => !!x.crossing),
      cuffs[0],
    ),
    undefined,
  );
});

test('separate facings without a sewn tab, flat stretch bands and unmatched corners retain their ordinary views', () => {
  const other = constructionTimeline(draft(''));
  assert.deepEqual(other.problems, []);
  assert.ok(!other.actions.some((a) => tabJunction(other, a)));
  const flat = t.actions.filter(
    (a) =>
      a.kind === 'pin' &&
      a.join?.mechanics === 'stretch' &&
      !a.copies.some((c) => cuffs.some((f) => copyId(f.copies[0]) === copyId(c))),
  );
  assert.ok(flat.length > 0 && flat.every((a) => !cuffJunction(t, a)));
  const f = tabs[0];
  const moved = {
    ...f,
    paths: f.paths.map((path, k) => (k ? path.map((p) => ({ ...p, y: p.y + 1 })) : path)),
  };
  assert.equal(tabJunction(t, moved), undefined);
  assert.equal(cornerStudy(t, moved), undefined);
  assert.equal(cornerStudy({ ...t, stitchMm: 0 }, f), undefined);
});
