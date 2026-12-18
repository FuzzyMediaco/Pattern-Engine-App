import {addCarry,finishCarry} from '../stitch/carry.ts';
import type { ConfirmedDraftSpec } from '../types/pattern.ts';
import {
  addApplique,
  addPocket,
  block,
  mate,
  mm,
  notchOnEdge,
  numeric,
  pt,
  rect,
  selected,
  step,
  type Plan,
} from './blocks.ts';
import type { RecipeId } from './recipeInfo.ts';

export function buildBag(
  plan: Plan,
  spec: ConfirmedDraftSpec,
  family: RecipeId,
  w: number,
  h: number,
  depth: number,
) {
  const backpack = family === 'backpack',
    pouch = family === 'pouch';
  const drawstring =
    selected(spec, 'drawstring', 'cinch') || (backpack && !selected(spec, 'zip', 'zipper', 'zipped'));
  const zip = !drawstring && (pouch || selected(spec, 'zipper', 'zip', 'zipped'));
  const lined = selected(spec, 'lining', 'lined');
  const strap = !pouch || selected(spec, 'straps', 'strap', 'wristlet', 'handle');
  const sa = spec.seamAllowanceMm;
  const baseDepth = Math.min(depth, h * 0.8, w * 0.8),
    c = baseDepth / 2;
  const outerW = w + baseDepth,
    outerH = h + c;
  const shape =
    c > 0
      ? [
          pt(0, 0),
          pt(outerW, 0),
          pt(outerW, outerH - c),
          pt(outerW - c, outerH - c),
          pt(outerW - c, outerH),
          pt(c, outerH),
          pt(c, outerH - c),
          pt(0, outerH - c),
        ]
      : rect(outerW, outerH);
  const front = block('bag-front', 'Outer front panel', shape);
  const back = block('bag-back', 'Outer back panel', shape);
  const bottomStart = c ? 4 : 2,
    bottomEnd = c ? 5 : 3;
  const shellPair = (a: typeof front, b: typeof front) => {
    mate(a, 'right side', 1, 2, b, 'right side', 1, 2);
    mate(a, 'base seam', bottomStart, bottomEnd, b, 'base seam', bottomStart, bottomEnd);
    mate(a, 'left side', shape.length - 1, 0, b, 'left side', shape.length - 1, 0);
    if (c) {
      for (const p of [a, b]) {
        mate(p, 'right box corner across', 2, 3, p, 'right box corner down', 3, 4);
        mate(p, 'left box corner up', 5, 6, p, 'left box corner across', 6, 7);
      }
    }
    notchOnEdge(a, 1);
    notchOnEdge(b, 1);
  };
  shellPair(front, back);
  plan.blocks.push(front, back);
  if (lined) {
    const a = block('lining-front', 'Lining front panel', shape, 1, 'Lining');
    const b = block('lining-back', 'Lining back panel', shape, 1, 'Lining');
    shellPair(a, b);
    plan.blocks.push(a, b);
  }
  plan.cutting.push(
    `The base is ${mm(w)} wide × ${mm(baseDepth)} deep. The flattened opening is ${mm(outerW)} across. Transfer the square corner cut-outs intact.`,
  );
  addPocket(plan, spec, front, w, h);
  addApplique(plan, spec, front, w, h);
  if (strap) {
    const length = numeric(
      spec.options?.strapLengthMm,
      backpack ? Math.max(420, h * 1.7) : pouch ? 250 : Math.max(350, h * 1.7),
      65,
      1800,
    );
    const width = numeric(spec.options?.strapWidthMm, Math.min(30, Math.max(10, w * 0.085)), 8, 75);
    const straps = block(
      'strap',
      backpack ? 'Shoulder strap' : pouch ? 'Wrist loop' : 'Carry handle',
      rect(width * 2, length),
      pouch ? 1 : 2,
    );
    plan.blocks.push(straps);
    step(
      plan,
      'Turn and topstitch straps',
      `Fold each ${mm(length)} strap lengthwise with right sides together. Sew along the long edge. Turn and press flat with the seam centred underneath. Topstitch along both edges for a finished width of ${mm(width)}.`,
      ['strap'],
    );
    if (backpack) {
      const rw = Math.max(2 * width, 40);
      plan.blocks.push(block('backing', 'Strap reinforcement patch', rect(rw, rw), 4, 'Interfacing'));
      step(
        plan,
        'Anchor the shoulder straps',
        `Apply four reinforcement patches on the reverse of the back, two near the top and two near the lower corners, clear of the casing and boxed base. Turn strap ends under by ${mm(sa)}. Adjust length against the wearer, then sew each end through its patch with a box and diagonal cross, leaving one shoulder loop on each side.`,
        ['strap', 'backing', 'bag-back'],
      );
    } else if (pouch) {
      step(
        plan,
        'Position the wrist loop',
        'Fold the strap in half. Stack the raw ends on one side of the front just below the top closure. The loop points inward; baste inside the seam allowance.',
        ['strap', 'bag-front'],
      );
    } else {
      step(
        plan,
        'Attach the carry handles',
        'Centre one handle on each outer panel. Keep its ends equally spaced to either side of the centre and clear of the top finishing seam. Turn the ends under, extend them at least twice the strap width down the outer face and stitch a reinforced box with a diagonal cross at each end.',
        ['strap', 'bag-front', 'bag-back'],
      );
    }
  }
  addCarry(plan, spec);
  if (zip) {
    plan.notions.push({
      item: 'Zipper',
      spec: 'Closed-end nylon coil fitted to the top opening',
      quantity: `1, ${mm(outerW)} between end seams`,
    });
    step(
      plan,
      'Set the top zipper',
      `Centre the zipper face down on the front top edge, raw edge aligned with tape. ${lined ? 'Sandwich with the front lining, right side facing the outer. ' : ''}Sew beside the coil with a zipper foot. Repeat for the back${lined ? ' and back lining' : ''} on the other tape, fold panels away and topstitch. Open the zipper halfway before sewing the sides.`,
      ['bag-front', 'bag-back', ...(lined ? ['lining-front'] : [])],
      'top',
    );
  }
  step(
    plan,
    'Sew the side and base seams',
    `Pin the outer panels right sides together. Stitch the two vertical sides and the straight bottom edge. ${c ? 'Keep both square corner cut-outs open.' : ''} ${lined ? 'Repeat with the lining panels, leaving a hand-width turning gap in the lining bottom.' : 'Finish exposed raw edges with zigzag or overlock stitches.'}`,
    ['bag-front', 'bag-back', ...(lined ? ['lining-back'] : [])],
  );
  if (c)
    step(
      plan,
      'Box the lower corners',
      `Pull apart each corner opening and align its side seam directly over its bottom seam. Spread the allowances and stitch across the full ${mm(baseDepth)} opening. Repeat for both corners${lined ? ' and both lining corners' : ''}. Check the seams meet at the centre of each boxed end.`,
      ['bag-front', 'bag-back'],
      'bottom',
    );
  if (!zip) {
    if (lined)
      step(
        plan,
        'Join the lining at the rim',
        'Place the outer bag inside the lining with right sides touching. Match the side seams, stitch around the complete rim, then pull the shell through the gap left in the lining.',
        ['bag-front', 'lining-front'],
        'top',
      );
    else
      step(
        plan,
        'Finish the rim',
        `Finish the top raw edge, fold it inward along the marked stitch line by ${mm(sa)}, press, and topstitch the hem all around.`,
        ['bag-front', 'bag-back'],
        'top',
      );
    if (drawstring) {
      const casingH = Math.min(25, h * 0.12),
        space = Math.min(10, outerW * 0.02);
      const casing = block('casing', 'Drawcord casing', rect(outerW - 2 * space, casingH * 2), 2);
      plan.blocks.push(casing);
      plan.notions.push({
        item: 'Drawcord',
        spec: 'Flat cord or smooth cotton twill tape',
        quantity: `2 lengths of ${mm(outerW * 2 + 160)}`,
      });
      step(
        plan,
        'Add the drawcord casings',
        `Turn the short ends of both casing pieces in by the seam allowance. Press the long allowances inward, then fold each strip in half lengthwise. Edge-stitch its long edges to one side of the bag just below the rim. Leave both ends open, with a ${mm(space)} clearance beside each side seam.`,
        ['casing', 'bag-front', 'bag-back'],
        'top',
      );
      step(
        plan,
        'Thread the drawcords',
        'Run one cord through both casings in a loop and bring it back out at its starting side. Run the other cord from the opposite side. Knot each pair of ends and pull from opposite sides to test the closure.',
        ['casing'],
        'top',
      );
    } else if (selected(spec, 'snap', 'snaps', 'press stud', 'button')) {
      plan.notions.push({ item: 'Sew-on snap', spec: 'Two-part fastening', quantity: '1 set' });
      step(
        plan,
        'Fit the top fastening',
        'Mark the centre line on both sides just below the rim. Stitch one half of a sew-on snap to each facing surface. Close the snap to verify placement before securing the final stitches.',
        ['bag-front', 'bag-back'],
        'top',
      );
    }
  }
  if (lined)
    step(
      plan,
      'Close and settle the lining',
      `${zip ? 'Turn right side out through the lining gap and open zipper. ' : ''}Turn the gap allowances inward and stitch it closed. Push the lining into the bag and settle the corners. Press the rim clear of the closure.`,
      ['lining-front', 'bag-front'],
    );
  finishCarry(plan, spec);
  step(
    plan,
    'Check the finished bag',
    'Turn the bag right side out, settle the boxed base and trim loose threads. Test the opening and any straps with a light load, inspecting the stress points before use.',
    ['bag-front', 'bag-back'],
  );
}
