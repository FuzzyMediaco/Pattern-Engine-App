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

export function buildCushion(plan: Plan, spec: ConfirmedDraftSpec, w: number, h: number) {
  const zip = selected(spec, 'zipper', 'zip', 'zipped');
  const envelope = !zip && !selected(spec, 'stuffed', 'ladder', 'closed');
  if (envelope) {
    const overlap = h * 0.29,
      backH = (h + overlap) / 2;
    const front = block('front', 'Cushion front', rect(w, h));
    const upper = block('back-upper', 'Upper envelope back', rect(w, backH));
    const lower = block('back-lower', 'Lower envelope back', rect(w, backH));
    plan.blocks.push(front, upper, lower);
    mate(front, 'top', 0, 1, upper, 'top', 0, 1);
    mate(front, 'bottom', 2, 3, lower, 'bottom', 2, 3);
    notchOnEdge(front, 0);
    notchOnEdge(front, 2);
    notchOnEdge(upper, 0);
    notchOnEdge(lower, 2);
    addApplique(plan, spec, front, w, h);
    addPocket(plan, spec, front, w, h);
    if (selected(spec, 'lining', 'lined')) {
      plan.blocks.push(
        block('lining-front', 'Front underlining', rect(w, h), 1, 'Lining'),
        block('lining-back', 'Back underlining', rect(w, backH), 2, 'Lining'),
      );
      step(
        plan,
        'Underline the panels',
        'Smooth each underlining against the wrong side of its matching panel and baste within the seam allowance. Treat the paired layers as one.',
        ['front', 'lining-front', 'lining-back'],
      );
    }
    step(
      plan,
      'Hem the envelope edges',
      `On the lower edge of the upper back and upper edge of the lower back, turn the raw edge in twice by ${mm(spec.seamAllowanceMm / 2)} each time. Press and topstitch both hems.`,
      ['back-upper', 'back-lower'],
    );
    step(
      plan,
      'Overlap the backs',
      `Place the front face up. Lay the upper back face down matching the top corners, then the lower back face down matching the lower corners. The hemmed edges overlap by ${mm(overlap)}. Baste the overlapping layers at the side edges.`,
      ['front', 'back-upper', 'back-lower'],
    );
    step(
      plan,
      'Close the outer seams',
      'Sew around all four edges. Reinforce the overlap at the sides, finish the raw edges, and trim the corners clear of the stitching.',
      ['front', 'back-upper', 'back-lower'],
    );
    plan.notions.push({
      item: 'Cushion pad',
      spec: `Nominal finished cover size ${mm(w)} × ${mm(h)}`,
      quantity: '1',
    });
    step(
      plan,
      'Turn and fit the pad',
      'Turn the cover through the envelope opening. Ease the corners out, press the edges, then fit the pad into one side of the envelope followed by the other. Smooth the overlap across the back.',
      ['front', 'back-upper', 'back-lower'],
    );
    return;
  }
  const front = block('front', 'Cushion front', rect(w, h)),
    back = block('back', 'Cushion back', rect(w, h));
  plan.blocks.push(front, back);
  ['top', 'right', 'bottom', 'left'].forEach((label, i) =>
    mate(front, label, i, (i + 1) % 4, back, label, i, (i + 1) % 4),
  );
  notchOnEdge(front, 2);
  notchOnEdge(back, 2);
  addApplique(plan, spec, front, w, h);
  addPocket(plan, spec, front, w, h);
  if (selected(spec, 'lining', 'lined')) {
    plan.blocks.push(block('underlining', 'Cushion underlining', rect(w, h), 2, 'Lining'));
    step(
      plan,
      'Underline each panel',
      'Pin one underlining to the wrong side of each outer panel. Smooth from the centre outward and baste within the seam allowance. Treat each pair as one panel from this point.',
      ['underlining', 'front', 'back'],
    );
  }
  if (zip) {
    const zipLength = Math.min(w * 0.85, Math.max(w * 0.6, w - 70));
    plan.notions.push({
      item: 'Closed-end zipper',
      spec: `Fit to a ${mm(zipLength)} opening`,
      quantity: '1',
    });
    step(
      plan,
      'Set the cushion zipper',
      `Join the lower panel edges right sides together and mark a centred ${mm(zipLength)} opening. Stitch the two short end sections firmly and baste the centre. Press open, centre the zipper beneath the seam, stitch both tapes, remove the basting, and open it halfway.`,
      ['front', 'back'],
      'bottom',
    );
  }
  step(
    plan,
    'Join the cushion cover',
    `Place the outer faces together, align the corners and sew ${zip ? 'the three remaining edges' : 'around all four sides, leaving half of the lower side open for turning and inserting the pad'}. Secure both ends of the stitching. Trim the corner allowances diagonally, clear of the stitches.`,
    ['front', 'back'],
  );
  plan.notions.push({
    item: 'Cushion pad',
    spec: `Nominal finished cover size ${mm(w)} × ${mm(h)}`,
    quantity: '1',
  });
  step(
    plan,
    'Insert the pad and close',
    `Turn the cover through the opening. Ease the corners out with a blunt tool, press, and fit the cushion pad. ${zip ? 'Close the zipper and check that the teeth move freely.' : 'Fold the turning allowances to the inside and ladder-stitch the opening shut.'}`,
    ['front', 'back'],
    'bottom',
  );
}
export function buildSkirt(plan: Plan, spec: ConfirmedDraftSpec, w: number, h: number) {
  const waist = spec.measurements!.waist;
  const hip = spec.measurements!.hip ?? spec.measurements!.hips;
  const opening = Math.max(waist * 1.55, hip + 70);
  const panelW = opening / 2,
    hemW = Math.max(panelW * 1.15, w);
  const band = Math.max(15, Math.min(40, h * 0.06)),
    inset = (hemW - panelW) / 2;
  const len = Math.max(35, h - band);
  const outline = [pt(inset, 0), pt(inset + panelW, 0), pt(hemW, len), pt(0, len)];
  const front = block('skirt-front', 'Skirt front', outline),
    back = block('skirt-back', 'Skirt back', outline);
  const casing = block('waistband', 'Waistband half', rect(panelW, band * 2), 2);
  plan.blocks.push(front, back, casing);
  mate(front, 'left side', 3, 0, back, 'left side', 3, 0);
  mate(front, 'right side', 1, 2, back, 'right side', 1, 2);
  mate(front, 'waist join', 0, 1, casing, 'first long edge, front half', 0, 1);
  mate(back, 'waist join', 0, 1, casing, 'first long edge, back half', 0, 1);
  notchOnEdge(front, 0);
  notchOnEdge(back, 0);
  notchOnEdge(casing, 0);
  plan.cutting.push(
    `Draft uses a ${mm(waist)} body waist, ${mm(hip)} hip and ${mm(h)} finished length. Verify the ${mm(opening)} fabric opening clears the hips before cutting. The elastic determines final waist fit.`,
  );
  addPocket(plan, spec, front, panelW, len);
  addApplique(plan, spec, front, panelW, len);
  step(
    plan,
    'Join the skirt sides',
    'Pin front and back right sides together, matching the waist and hem ends. Sew the two side seams, then finish the raw edges and press the seams toward the back.',
    ['skirt-front', 'skirt-back'],
  );
  const lined = selected(spec, 'lined', 'lining');
  if (lined) {
    const liningLen = Math.max(15, len - Math.min(35, len * 0.12));
    const liningHem = panelW + ((hemW - panelW) * liningLen) / len;
    const shape = [
      pt(inset, 0),
      pt(inset + panelW, 0),
      pt(inset + (liningHem + panelW) / 2, liningLen),
      pt(inset - (liningHem - panelW) / 2, liningLen),
    ];
    const lf = block('lining-front', 'Skirt lining front', shape, 1, 'Lining'),
      lb = block('lining-back', 'Skirt lining back', shape, 1, 'Lining');
    plan.blocks.push(lf, lb);
    mate(lf, 'left side', 3, 0, lb, 'left side', 3, 0);
    mate(lf, 'right side', 1, 2, lb, 'right side', 1, 2);
    step(
      plan,
      'Add the shorter lining',
      'Join the lining side seams right sides together. Finish the cut edge, press the included 12 mm hem upward, and stitch it separately. Slip inside the outer skirt with the wrong sides touching, align the side seams and baste the waist edges together.',
      ['lining-front', 'lining-back', 'skirt-front'],
    );
  }
  plan.notions.push({
    item: 'Non-roll elastic',
    spec: `${mm(Math.max(8, band - 5))} wide, fit to the wearer`,
    quantity: `Up to ${mm(waist + 40)} before fitting and overlap`,
  });
  step(
    plan,
    'Make the waistband ring',
    'Join both short ends of the two waistband halves right sides together to make a continuous ring. Press the short seams open. Fold the band lengthwise with wrong sides together and press a centre crease.',
    ['waistband'],
  );
  step(
    plan,
    'Attach the waistband',
    'Open the ring out again. Join one long edge to the skirt waist, right sides together, matching short band seams to side seams. Press allowances up into the band. Press the free long allowance inward, fold on the centre crease, and stitch just over the waist seam, leaving a small gap for elastic.',
    ['waistband', 'skirt-front', 'skirt-back'],
    'top',
  );
  step(
    plan,
    'Fit the waist elastic',
    `Thread elastic through the casing with a safety pin. Pin its ends temporarily, try it on, and check it can stretch over the hips. Overlap by 20 mm, stitch the overlap securely, ease it into the casing and sew the gap closed. Distribute gathers around the ${mm(waist)} waist.`,
    ['waistband'],
    'top',
  );
  step(
    plan,
    'Level and hem the skirt',
    `Try on and level the hem. Finish the outer raw edge, fold the included 25 mm hem allowance up and stitch. Press lightly and confirm the elastic and hem move freely.`,
    ['skirt-front', 'skirt-back'],
    'bottom',
  );
}
export function buildRoll(plan: Plan, spec: ConfirmedDraftSpec, w: number, h: number) {
  const front = block('face', 'Organiser inner panel', rect(w, h));
  const back = block('back', 'Organiser outer panel', rect(w, h));
  const pocketH = h * 0.53;
  const pocket = block('slot-pocket', 'Divided slot pocket', rect(w, pocketH), 2);
  const tie = block('tie', 'Wrap tie', rect(24, Math.max(180, w * 1.6)), 1, 'Contrast');
  plan.blocks.push(front, back, pocket, tie);
  const slots = Math.round(numeric(spec.options?.slotCount ?? spec.options?.pocketCount, 6, 2, 24));
  mate(front, 'lower edge', 2, 3, back, 'lower edge', 2, 3);
  mate(front, 'top edge', 0, 1, back, 'top edge', 0, 1);
  mate(pocket, 'pocket lower edge', 2, 3, front, 'pocket placement edge', 2, 3);
  notchOnEdge(front, 0);
  notchOnEdge(back, 0);
  notchOnEdge(pocket, 0);
  addApplique(plan, spec, back, w, h);
  step(
    plan,
    'Finish the pocket opening',
    'Join the two slot-pocket pieces right sides together along the top long edge. Open flat, then fold wrong sides together and press. Topstitch the enclosed top edge.',
    ['slot-pocket'],
    'top',
  );
  step(
    plan,
    'Divide the tool slots',
    `Set the pocket on the right side of the inner panel, aligning the sides and bottom. Baste those three edges. Mark ${slots} equal slots of ${mm(w / slots)} on the finished width. Stitch the interior division lines through the pocket and inner panel only; backstitch at the pocket openings.`,
    ['slot-pocket', 'face'],
  );
  step(
    plan,
    'Prepare the wrap tie',
    'Fold the tie lengthwise, right sides together. Sew the long edge and both ends, leaving a small turning gap. Turn, press and topstitch shut. Mark its midpoint and anchor the midpoint at half height on the outer panel near one side seam, leaving both tie tails free.',
    ['tie', 'back'],
  );
  step(
    plan,
    'Close the shell',
    'Lay both panels right sides together. Tuck all tie tails and the pocket inside. Sew the perimeter, leaving a hand-width gap in the top edge. Clip the corners and turn through the gap.',
    ['face', 'back', 'slot-pocket'],
  );
  step(
    plan,
    'Topstitch and test the roll',
    'Turn the opening allowances inward and topstitch around the entire outer edge. Insert tools from the open pocket top and roll from the side opposite the tie. Wrap the tie around the roll and fasten in a bow.',
    ['face', 'back', 'tie'],
  );
}
