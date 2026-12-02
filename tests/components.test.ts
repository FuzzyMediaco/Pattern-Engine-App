import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIntakeSpec, processLocalIntake } from '../src/local/intake';
import { draftLocalPattern, updateLocalGuide } from '../src/local/construction';
import { starterDesign, type Starter } from '../src/local/developable/starters';
import { sampleGeometry, geometryPath, pt } from '../src/local/developable/geometry';
import { developTube } from '../src/local/developable/forms';
import { normalizeVertices } from '../src/local/geometryTools';
import { exportBlockers } from '../src/utils/exportReadiness';
import { readProjectJson } from '../src/local/libraryFormat';
import { planCuttingLayout } from '../src/local/materialLayout';
import { componentAssembly } from '../src/utils/componentAssembly';
import type { ConfirmedDraftSpec } from '../src/types/pattern';
import lab from '../docs/qa/component-lab-fixtures.json';
import { DOMImplementation, DOMParser, XMLSerializer } from '@xmldom/xmldom';
Object.assign(globalThis, { DOMParser, XMLSerializer, document: { implementation: new DOMImplementation() } });

function spec(preset: Starter): ConfirmedDraftSpec {
  return { ...buildIntakeSpec('components', 'component design', 'mm'), componentDesign: starterDesign(preset) };
}

test('an invalid or missing outline never becomes a printable rectangle', () => {
  assert.throws(() => normalizeVertices([]), /three finite vertices/);
  assert.throws(() => normalizeVertices([pt(0, 0), pt(0, 2), pt(0, 4)]), /usable area/);
  assert.throws(() => normalizeVertices([pt(0, 0), pt(Infinity, 2), pt(4, 4)]), /finite/);
  const draft = spec('flat');
  draft.componentDesign!.panels[0].form = { kind: 'outline', geometry: {
    version: 1, start: pt(0, 0),
    edges: [{ kind: 'line', id: 'a', to: pt(20, 0) }, { kind: 'line', id: 'b', to: pt(0, 20) }],
  } };
  assert.throws(() => draftLocalPattern(draft), /stitch outline is open/);
  const geometry = draft.componentDesign!.panels[0].form.geometry;
  geometry.edges.push({ kind: 'line', id: 'c', to: pt(20, 20) }, { kind: 'line', id: 'd', to: pt(0, 0) });
  assert.throws(() => draftLocalPattern(draft), /crosses itself/);
});

test('analytic tube developments match the known slant and circumference across 96 dimension pairs', () => {
  const circle = 2 * Math.PI;
  for (let i = 0; i < 96; i++) {
    const R = 35 + (i * 37 % 125), r = i % 3 === 0 ? R : i % 3 === 1 ? 0 : 11 + (i * 39 % (R - 11));
    const height = 27 + (i * 73 % 680);
    const geometry = developTube(R * 2, r * 2, height);
    const { points, ranges } = sampleGeometry(geometry);
    const walk = (name: string) => {
      const edge = ranges.get(name)!;
      return points.slice(edge.start, edge.end).reduce((sum, p, j) => {
        const next = points[(edge.start+j+1) % points.length];
        return sum + Math.hypot(p.x-next.x, p.y-next.y);
      }, 0);
    };
    assert.ok(Math.abs(walk('largeRimA') + walk('largeRimB') - circle * R) < 0.051);
    assert.ok(Math.abs(walk('seamEnd') - Math.sqrt(height ** 2 + (R-r) ** 2)) < 1e-6);
    if (r > 0) assert.ok(Math.abs(walk('smallRimA') + walk('smallRimB') - circle * r) < 0.051);
  }
});

test('all component laboratory briefs pass and portable projects preserve canonical outlines and stitches', () => {
  for (const fixture of lab) {
    const draft = draftLocalPattern(fixture.spec as ConfirmedDraftSpec);
    assert.deepEqual(exportBlockers(draft), [], fixture.id);
    const reopened = readProjectJson(JSON.stringify(draft));
    assert.deepEqual(exportBlockers(reopened), [], fixture.id + ' reopened');
    assert.deepEqual(reopened.pieces.map(p => p.geometry), draft.pieces.map(p => p.geometry));
    assert.deepEqual(reopened.draftSpec?.componentDesign, draft.draftSpec?.componentDesign);
    assert.deepEqual(updateLocalGuide(reopened, 10).pieces, reopened.pieces);
  }
});

test('linked bands regenerate with the rounded profile and preserve the fabric lengthwise grain', () => {
  for (let i = 0; i < 24; i++) {
    const brief = spec('box'), design = brief.componentDesign!;
    const face = design.panels[0];
    face.form = { kind: 'panel', width: 280 + i * 23, height: 240 + i * 17, corner: 12 + i };
    const draft = draftLocalPattern(brief);
    assert.deepEqual(exportBlockers(draft), [], 'size ' + i);
    const { width, height, corner } = face.form;
    const perimeter = 2*(width + height - 4*corner) + 2*Math.PI*corner;
    assert.ok(Math.abs(draft.pieces[1].widthMm - perimeter) < 0.11);
    const layout = planCuttingLayout(draft.pieces);
    assert.ok(layout[0].placements.every(p => p.bounds.right <= 1400));
  }
});

test('a slant, cap and open rim produce a 3D assembly measured from the stitch pieces', () => {
  const pattern = draftLocalPattern(spec('cover'));
  const wall = componentAssembly(pattern, pattern.pieces[0], 1);
  const cap = componentAssembly(pattern, pattern.pieces[1], 1);
  assert.ok(wall && cap);
  wall.geometry.computeBoundingBox();
  cap.geometry.computeBoundingBox();
  assert.ok(Math.abs(wall.geometry.boundingBox!.max.y - 260) < 0.06);
  assert.ok(Math.abs(cap.geometry.boundingBox!.max.y - wall.geometry.boundingBox!.max.y) < 1e-5);
  assert.ok(Math.abs(cap.geometry.boundingBox!.max.x - 90) < 0.06);
  wall.geometry.dispose();
  cap.geometry.dispose();
  wall.seamLineGeometry.dispose();
  cap.seamLineGeometry.dispose();
});

test('invalid seam interfaces, contradictory inputs and unregistered geometry block printing', () => {
  const mismatched = spec('cover');
  mismatched.componentDesign!.panels[1].form = { kind: 'circle', diameter: 165 };
  assert.ok(exportBlockers(draftLocalPattern(mismatched)).some(reason => reason.includes('S2')));
  const pod = spec('pod');
  delete pod.componentDesign!.joins.at(-1)!.turningGapMm;
  assert.ok(exportBlockers(draftLocalPattern(pod)).some(reason => reason.includes('turning gap')));
  const authored = draftLocalPattern(spec('cover'));
  authored.pieces[0].pathD = geometryPath(authored.pieces[1].geometry!);
  assert.ok(exportBlockers(authored).some(reason => /contour|outline/i.test(reason)));
  const nested = spec('flat');
  nested.gradingStyle = 'multi-size';
  assert.ok(exportBlockers(draftLocalPattern(nested)).some(reason => /independently drafted sizes/i.test(reason)));
});

test('intentional stretch seams require a stated ratio and compatible fabric', () => {
  const project = spec('cover');
  const j = project.componentDesign!.joins[1];
  const j2 = project.componentDesign!.joins[2];
  j.mode = j2.mode = 'stretch';
  j.ratio = j2.ratio = 1.2;
  project.componentDesign!.panels[1].form = { kind: 'circle', diameter: 150 };
  assert.ok(exportBlockers(draftLocalPattern(project)).some(s => s.includes('compatible stretch fabric')));
  project.fabricType = 'Cotton jersey';
  assert.ok(exportBlockers(draftLocalPattern(project)).some(s => s.includes('measured stretch')));
  project.componentDesign!.measuredStretchPercent = 25;
  assert.deepEqual(exportBlockers(draftLocalPattern(project)), []);
});

test('descriptions provide component measurements while photo-only intake leaves sizing unresolved', async () => {
  const turn = await processLocalIntake({
    userText: 'Tapered cover large diameter 28 cm, small diameter 17 cm, axial length 24 cm.',
    unitSystem: 'mm', history: [], rejectionCount: 0,
  });
  assert.equal(turn.confirmedSpec?.constructionId, 'components');
  assert.deepEqual(turn.confirmedSpec!.componentDesign!.panels.map(p => p.form), [
    { kind: 'frustum', largeDiameter: 280, smallDiameter: 170, axialLength: 240 },
    { kind: 'circle', diameter: 170 },
  ]);
  const photoOnly = await processLocalIntake({
    userText: '', unitSystem: 'mm', history: [], rejectionCount: 0,
    referencePhotos: [{ base64: 'x', mimeType: 'image/svg+xml' }, { base64: 'x', mimeType: 'image/svg+xml' }],
  });
  assert.equal(photoOnly.confirmedSpec, undefined);
  assert.match(photoOnly.assistantReply, /real dimensions/);
});

test('independent size sets keep their own canonical contours and validation', () => {
  const request = spec('box');
  const alternate = structuredClone(request.componentDesign!);
  alternate.panels[0].form = { kind: 'panel', width: 365, height: 280, corner: 28 };
  request.componentSizes = [{ label: 'Large', design: alternate }];
  request.gradingStyle = 'multi-size';
  const draft = draftLocalPattern(request);
  assert.deepEqual(draft.availableSizes, ['Custom', 'Large']);
  assert.deepEqual(exportBlockers(draft), []);
  assert.deepEqual(exportBlockers(readProjectJson(JSON.stringify(draft))), []);
  const face = draft.pieces[0];
  assert.notEqual(face.gradedContours[0].pathD, face.gradedContours[1].pathD);
  assert.equal(Math.max(...face.gradedContours[1].points.map(p => p.x)), 365);
  request.componentSizes[0].design = structuredClone(request.componentDesign!);
  assert.throws(() => draftLocalPattern(request), /distinct component dimensions/);
});

test('a backing layer uses measured matching edges and leaves the host boundaries available', () => {
  const draft = spec('flat');
  const design = draft.componentDesign!;
  const panel = design.panels[0];
  design.panels.push({ ...panel, id: 'backing', label: 'Padding backing', material: 'Interfacing' });
  design.joins = design.finishes.map(({ edge }) => ({
    a: { ...edge, panel: 'backing' }, b: edge, overlay: true, orientation: 'same', mode: 'match',
  }));
  const pattern = draftLocalPattern(draft);
  assert.deepEqual(exportBlockers(pattern), []);
  assert.equal(pattern.techPack.materials.length, 2);
  assert.ok(pattern.techPack.assemblySteps.some(step => step.sourceInstruction?.includes('Baste the backing edge')));
});
