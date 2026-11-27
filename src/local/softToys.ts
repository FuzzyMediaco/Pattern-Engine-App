import { computeEdgeArcLength } from './geometryTools.ts';
import type { ConfirmedDraftSpec } from '../types/pattern.ts';
import {
  addApplique,
  block,
  ellipse,
  mate,
  mm,
  notch,
  numeric,
  pt,
  selected,
  step,
  type Plan,
} from './blocks.ts';

export function buildOctopus(plan: Plan, spec: ConfirmedDraftSpec, w: number, h: number) {
  const gores = Math.round(numeric(spec.options?.gores, 6, 4, 12));
  const limbs = Math.round(numeric(spec.options?.limbs, 8, 4, 12));
  // Width is fingertip span. Keep the dome narrow enough to leave a distinct arm on each side.
  const diameter = Math.min(w * 0.45, h * 1.02);
  const length = (w - diameter) / 2;
  // Sampling by quarters also preserves the disk diameter with an odd gore count.
  const samplesPerGore = 8;
  const basePts = ellipse(diameter, diameter, gores * samplesPerGore);
  // The printed disk follows the smoothed stitch path through its perimeter points.
  const baseArc = computeEdgeArcLength(basePts, 0, samplesPerGore);
  const sides = 18;
  const capHeight = h * 0.93;
  let meridian = 0;
  let lastR = 0,
    lastY = 0;
  const right = Array.from({ length: sides + 1 }, (_, i) => {
    const angle = ((i / sides) * Math.PI) / 2;
    const r = (diameter / 2) * Math.sin(angle),
      y = capHeight * (1 - Math.cos(angle));
    meridian += Math.hypot(r - lastR, y - lastY);
    lastR = r;
    lastY = y;
    return pt(baseArc * 0.5 * Math.sin(angle), meridian);
  });
  const outline = [
    ...right,
    ...right
      .slice(1)
      .reverse()
      .map((p) => pt(-p.x, p.y)),
  ];
  const gore = block('head-gore', 'Dome head gore', outline, gores);
  const base = block('base', 'Circular underside', basePts);
  const rootWidth = Math.min(((baseArc * gores) / limbs) * 0.77, length * 0.55);
  const armPoints = [
    pt(0, 0),
    pt(rootWidth, 0),
    pt(rootWidth * 0.95, length * 0.22),
    pt(rootWidth * 0.78, length * 0.55),
    pt(rootWidth * 0.64, length * 0.85),
    pt(rootWidth * 0.58, length * 0.97),
    pt(rootWidth * 0.48, length),
    pt(rootWidth * 0.39, length * 0.97),
    pt(rootWidth * 0.34, length * 0.85),
    pt(rootWidth * 0.22, length * 0.55),
    pt(rootWidth * 0.05, length * 0.22),
  ];
  const arm = block('tentacle', 'Tentacle panel', armPoints, limbs * 2);
  plan.blocks.push(gore, base, arm);
  mate(gore, 'right gore seam', 0, sides, gore, 'left gore seam', sides + 1, 0);
  mate(gore, 'base of one gore', sides, sides + 1, base, 'one gore interval', 0, samplesPerGore);
  mate(arm, 'tentacle side, paired copies', 1, 6, arm, 'tentacle side, paired copies', 1, 6);
  notch(gore, sides);
  notch(gore, sides + 1);
  for (let i = 0; i < gores; i++) notch(base, i * samplesPerGore, (i * 360) / gores);
  plan.cutting.push(
    `Mark ${gores} gore junctions and ${limbs} evenly spaced tentacle centres around the underside. Mark the turning opening along a head seam.`,
  );
  addApplique(plan, spec, gore, baseArc, capHeight);
  plan.notions.push(
    {
      item: 'Polyester filling',
      spec: 'Washable soft-toy fill',
      quantity: 'Enough for the dome and tentacle tips',
    },
    { item: 'Embroidery floss', spec: 'For stitched facial features', quantity: '1 skein' },
  );
  step(
    plan,
    'Sew the head gores',
    `Join the ${gores} head gores in pairs or short groups, right sides together, matching tips and base marks. Join the groups to make a closed dome. Leave a ${mm(Math.max(50, capHeight * 0.35))} turning gap in the middle of the last seam. Backstitch on both sides of the gap.`,
    ['head-gore'],
  );
  step(
    plan,
    'Stitch the face',
    'Mark the eyes symmetrically on the front of the joined dome. Embroider the face securely while you can reach the reverse. Tie off the floss inside.',
    ['head-gore'],
  );
  step(
    plan,
    'Make the tentacles',
    `Make ${limbs} pairs from the ${limbs * 2} panels. With right sides facing, stitch each pair down one side, around its rounded tip and back up the second side. Leave each short root open. Clip curves, turn, then stuff lightly toward the tip; leave the root flat.`,
    ['tentacle'],
  );
  step(
    plan,
    'Position the tentacles',
    `Distribute the ${limbs} roots evenly around the right side of the underside disk, matching root centres to your placement marks. Keep all tips pointing inward. Baste roots inside the seam allowance.`,
    ['base', 'tentacle'],
  );
  step(
    plan,
    'Join the dome and underside',
    `Place the dome and disk right sides together, sandwiching the tentacles. Match each of the ${gores} seams to its disk notch. Sew the entire base circle, keeping arm tips away from the seam. Clip the curved allowance without clipping the stitches.`,
    ['head-gore', 'base', 'tentacle'],
  );
  step(
    plan,
    'Stuff and close the head',
    'Turn right side out through the head opening. Check that every tentacle is caught before filling. Add small portions of stuffing until the dome holds its shape, then close the opening with a ladder stitch. Tug each join gently to check it holds.',
    ['head-gore', 'base', 'tentacle'],
  );
}
export function buildPlush(plan: Plan, spec: ConfirmedDraftSpec, w: number, h: number) {
  const animal = spec.objectName.toLowerCase();
  const hasEars = selected(spec, 'ears', 'ear') || /rabbit|bunny|bear|cat|fox|dog/.test(animal);
  const earH = hasEars ? h * (/rabbit|bunny/.test(animal) ? 0.3 : 0.16) : 0;
  const bodyH = h - earH,
    shape = ellipse(w, bodyH, 48);
  const front = block('front', 'Plush front panel', shape);
  const back = block('back', 'Plush back panel', shape);
  plan.blocks.push(front, back);
  mate(front, 'right outline', 0, 24, back, 'right outline', 0, 24);
  mate(front, 'left outline', 24, 0, back, 'left outline', 24, 0);
  notch(front, 12);
  notch(back, 12);
  notch(front, 36);
  notch(back, 36);
  addApplique(plan, spec, front, w, bodyH);
  if (hasEars) {
    const ew = w * 0.23;
    const ear = block(
      'ear',
      'Paired ear',
      /cat|fox/.test(animal)
        ? [pt(0, earH), pt(ew * 0.48, 0), pt(ew, earH)]
        : [
            pt(0, earH),
            pt(0, earH * 0.4),
            pt(ew * 0.14, earH * 0.12),
            pt(ew * 0.5, 0),
            pt(ew * 0.86, earH * 0.12),
            pt(ew, earH * 0.4),
            pt(ew, earH),
          ],
      4,
    );
    plan.blocks.push(ear);
    step(
      plan,
      'Make and baste the ears',
      'Pair the four ear pieces right sides together. Sew around the shaped edges, leaving the straight base open. Clip, turn and press. Place both ears face down on the front at matching positions on either side of the top centre, tips pointing inward. Baste across the bases.',
      ['ear', 'front'],
    );
  }
  plan.notions.push(
    { item: 'Stuffing', spec: 'Washable fibre fill', quantity: 'Enough to fill the shell evenly' },
    { item: 'Embroidery floss', spec: 'For the face', quantity: '1 skein' },
  );
  step(
    plan,
    'Embroider the face',
    'Mark the eyes and mouth on the front panel and embroider securely. Knot and bury the ends on the back of the fabric.',
    ['front'],
  );
  step(
    plan,
    'Join the body',
    `Put the front and back right sides together, sandwiching any ears inside. Match the paired notches and sew around the contour. Leave the marked ${mm(Math.max(50,w*0.25))} turning gap on the lower side. Clip curves closely without cutting the stitches.`,
    ['front', 'back'],
  );
  step(
    plan,
    'Fill and finish',
    'Turn right side out. Use small tufts of stuffing to fill the outline gradually. Fold the opening allowance inward and close with a ladder stitch. Check the joins and massage the filling into an even shape.',
    ['front', 'back'],
  );
}
