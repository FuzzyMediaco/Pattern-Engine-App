import type { ConfirmedDraftSpec, PatternPiece } from '../types/pattern';

export const shirtSteps = {
  cut: 'Cut and mark the shirt layers',
  fuse: 'Fuse the collar, stand and cuffs',
  darts: 'Stitch the back darts',
  front: 'Fold and stitch the front bands',
  back: 'Enclose the back in the yokes',
  shoulder: 'Enclose the shoulder joins',
  collar: 'Sew and turn the collar',
  stand: 'Enclose the collar in its stand',
  neck: 'Set the stand into the neckline',
  placket: 'Bind the sleeve openings',
  sleeve: 'Set the shirt sleeves',
  side: 'Fell the sleeve and body seams',
  pleat: 'Form the sleeve pleats',
  cuff: 'Assemble and attach the cuffs',
  hem: 'Hem and button the shirt',
};

export function profiledShirt(s: ConfirmedDraftSpec) {
  const o = s.options || {};
  return (
    (o.sleeveStyle ?? 'long') === 'long' &&
    (o.cuffStyle ?? 'angledBarrelCuff') === 'angledBarrelCuff' &&
    (o.hemStyle ?? 'straight') === 'straight' &&
    !o.boxPleat &&
    !o.splitYoke &&
    !o.separateButtonholePlacket &&
    !o.separateButtonPlacket
  );
}

export function simonOperations(pieces: PatternPiece[], spec: ConfirmedDraftSpec) {
  if (!profiledShirt(spec)) {
    return [
      {
        title: 'Review the selected shirt variant',
        instruction:
          'The selected native shirt variant produces a different arrangement of pieces. Check its printed fold lines and the FreeSewing Simon instructions before preparing a test garment. Its attachment sequence requires independent validation.',
        used: pieces,
      },
    ];
  }
  const steps: { title: string; instruction: string; used: PatternPiece[] }[] = [];
  function step(title: string, instruction: string, ...names: string[]) {
    steps.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  }
  const S = shirtSteps;
  const front = ['Front Left', 'Front Right'];
  const trim = ['Collar', 'Undercollar', 'Collar Stand', 'Cuff'];
  step(
    S.cut,
    'Cut the back on the fold, the two distinct fronts singly, and the sleeves in a left/right pair. Cut all fabric and fusible plies in the quantities shown. Mark centre fronts and back, shoulder points, sleeve notches, dart legs, slash lines, placket folds, cuff pleats and closures on both sides before removing the paper.',
  );
  step(
    S.fuse,
    'Apply each matching fusible to the wrong side of its fabric layer. Interface both collar layers and both stand layers. Interface the outer cuff of each mirrored pair. Press a fabric and interfacing test square first.',
    ...trim,
    ...trim.map((n) => n + ' interfacing'),
  );
  step(
    S.darts,
    'If a double-ended dart is drawn on the back, bring its two curved sewing lines together, right sides facing. Sew from the waist toward each end, taper to the marked tips, tie off and press both darts toward centre back.',
    'Back',
  );
  step(
    S.front,
    'Press each integrated front band on its own printed vertical fold lines, enclosing the raw edge. Align the printed centre-front marks and verify that the left and right fronts overlap at the button line. Topstitch each foldback and baste its top and hem ends in place.',
    ...front,
  );
  step(
    S.back,
    'Lay the body back between the two yoke layers, with outer yoke and back right sides together. Match centre back and armhole ends, sew all three layers across the upper back, flip both yokes upward and press.',
    'Back',
    'Yoke',
  );
  step(
    S.shoulder,
    'Join each front shoulder to the outer yoke. Roll the body toward the back-yoke seam, wrap the inside yoke over the rolled body and sew its shoulder edge over the first shoulder seam. Pull the body out through an open armhole.',
    'Yoke',
    ...front,
  );
  step(
    S.collar,
    'Place the upper collar and undercollar right sides together. Match the tip and centre-back marks, roll the slightly fuller upper layer over the smaller undercollar, and sew both ends and the outside edge. Grade the seam, trim the corners, turn and press the roll toward the underside. Leave the neck edge open.',
    'Collar',
    'Undercollar',
  );
  step(
    S.stand,
    'Centre the assembled collar between the two stands, matching centre back and keeping the marked space between each collar end and centre front. Sew the top edge and rounded stand ends, grade, turn and press.',
    'Collar',
    'Undercollar',
    'Collar Stand',
  );
  step(
    S.neck,
    'Match centre back, shoulder joins, front band edges and centre fronts. Stitch the outside stand to the shirt neck, keeping the neckline relaxed. Turn in the inside stand along its marks and topstitch over the attachment seam.',
    'Collar Stand',
    'Yoke',
    ...front,
  );
  step(
    S.placket,
    'Transfer and staystitch both sleeve slits. Slash only to the marked apex. Wrap one edge with the folded narrow underlap. Attach the tower on the other edge, turn its folds and pointed top under, cover the slit apex, then topstitch around the tower and reinforce its base. Keep both short cuff ends level.',
    'Sleeve',
    'Sleeve Placket Underlap',
    'Sleeve Placket Overlap',
  );
  step(
    S.sleeve,
    'With the shirt open at the sides, match the single notch to the front, paired notch to the back, sleeve crown to shoulder, and biceps ends to the underarms. Distribute only the specified cap ease between the marks. Sew the full armhole, keeping the two yoke plies together.',
    'Sleeve',
    'Yoke',
    'Back',
    ...front,
  );
  step(
    S.side,
    'Fold the sleeve and body right sides together. Match underarm junctions and sew each wrist-to-underarm and underarm-to-hem seam. On the flat-felled seams fold the wider allowance around its trimmed partner, press the fold flat and edgestitch it down.',
    'Sleeve',
    'Back',
    ...front,
  );
  step(
    S.pleat,
    'At each cuff make the marked knife pleats, matching the two outer lines of each pleat and folding on the central line. Press the pleats towards the slit and baste across the wrist stitching line. Check that the two sleeve placket edges remain free.',
    'Sleeve',
  );
  step(
    S.cuff,
    'Stitch the inner and outer cuff faces together along the angled corners and the free outer edge. Grade, turn and press. With the slit opened out, walk the outer cuff wrist edge onto the pleated sleeve, matching the underarm and slit marks. Sew to the cuff ends, fold the inside allowance over the seam and topstitch. Align the printed holes and buttons to check the wrist circumference.',
    'Sleeve',
    'Cuff',
  );
  step(
    S.hem,
    'At the shirt hem press the printed allowance up in two turns, enclose the front band ends and edgestitch. Sew buttonholes at the marked front, stand, cuffs and tower positions. Transfer the corresponding button centres through the holes before sewing the buttons. Check the collar and cuffs on the wearer.',
    'Back',
    'Collar Stand',
    'Cuff',
    'Sleeve Placket Overlap',
    'Sleeve Placket Underlap',
    ...front,
  );
  return steps;
}
