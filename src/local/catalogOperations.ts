import type { PatternPiece, ConfirmedDraftSpec } from '../types/pattern';
import { octoplushySteps } from './catalogOctoplushy';
import { simonOperations } from './simonOperations';
import { tamikoHiSteps } from './catalogTamikoHi';
import { jaegerGuide } from './catalogJaeger';
import { hugoSteps } from './catalogHugo';
import { pacoSteps } from './catalogPaco';
export const op = {
  prep: 'Cut and mark the pieces',
  shoulder: 'Join the shoulders',
  sleeve: 'Set the sleeves',
  side: 'Close the side and underarm seams',
  keyhole: 'Bind the back opening',
  neck: 'Attach the neckband',
  band: 'Attach the rib trims',
  hem: 'Finish the hems',
  robeSleeve: 'Attach the open sleeves',
  robeBand: 'Bind the front and neckline',
  robeBelt: 'Finish the belt and hems',
  skirtSide: 'Join the skirt panels',
  skirtZip: 'Install the side zipper',
  skirtBand: 'Fit the waistband',
  skirtHem: 'Level and hem the skirt',
  glove: 'Stitch the glove pairs',
  wrist: 'Finish the wrist openings',
};
export function catalogGuideOperations(
  id: string,
  pieces: PatternPiece[],
  spec: ConfirmedDraftSpec,
) {
  if (id === 'octoplushy' && (spec.options?.type ?? 'octoplushy') === 'octoplushy')
    return octoplushySteps(pieces, spec);
  if (id === 'simon') return simonOperations(pieces, spec);
  if (id === 'tamiko' || id === 'hi') return tamikoHiSteps(id, pieces, spec);
  if (id === 'jaeger') return jaegerGuide(pieces);
  if (id === 'hugo') return hugoSteps(pieces);
  if (id === 'paco') return pacoSteps(pieces);
  if (!['kimono', 'glove', 'teagan', 'sven', 'sandy'].includes(id)) return;
  const steps: Array<{ title: string; instruction: string; used: PatternPiece[] }> = [];
  const step = (title: string, instruction: string, ...names: string[]) =>
    steps.push({
      title,
      instruction,
      used: names.length ? pieces.filter((p) => names.includes(p.name)) : pieces,
    });
  step(
    op.prep,
    'Follow each cutting label for quantity, pairing, grain and fold. Transfer every printed matching mark and seam endpoint before lifting the paper. Check measurements on a test version.',
  );
  if (id === 'glove') {
    step(
      op.glove,
      'Cut the four panels as two left/right pairs. With the attractive faces together, stitch from one end of the wrist opening around the thumb, the intervening valleys and each fingertip, then down to the opposite wrist point. Clip the valleys close to the stitching without cutting it. Turn each finger using a blunt tool.',
      'Glove',
    );
    step(
      op.wrist,
      'Finish the open wrist edge of each glove with a narrow stretch hem. Check that the finished cuff stretches over the hand and recovers.',
      'Glove',
    );
  } else if (id === 'kimono') {
    step(
      op.shoulder,
      'Match the outer ends of each front shoulder to the back shoulder. Sew along the seam lines, then press the allowances open.',
      'Front',
      'Back',
    );
    step(
      op.robeSleeve,
      'With the garment open at the sides, align each sleeve midpoint with its shoulder. Sew one half of the inner sleeve edge to the front armhole and the other half to the back. Stop exactly at the marked underarm points.',
      'Front',
      'Back',
      'Sleeve',
    );
    step(
      op.side,
      'Fold each sleeve lengthwise with right sides together. Sew the sleeve underarm and continue from that intersection to the body hem. Finish the raw edges.',
      'Front',
      'Back',
      'Sleeve',
    );
    step(
      op.robeBand,
      'Press the band lengthwise in half. Match its centre to the back neck fold and distribute its ends along both front edges. Stitch one long edge to the robe. Turn the free allowance inside, cover the attachment seam and topstitch. Turn under and finish the band ends.',
      'Front',
      'Back',
      'Front and neck band',
    );
    step(
      op.robeBelt,
      'Turn up and stitch the body and sleeve hems. Fold the belt in half lengthwise, right sides together. Sew its long seam, turn the tube through one open end, press, turn both ends inward and topstitch closed.',
      'Sleeve',
      'Front',
      'Back',
      'Tie belt',
    );
  } else if (id === 'sandy') {
    step(
      op.skirtSide,
      'Mark the closure seam. Join all skirt sections in order, right sides together, sewing the marked closure seam only below the zipper stop. Finish each raw seam edge.',
      'Skirt',
    );
    step(
      op.skirtZip,
      'Place the top of the closed zipper at the waist stitching line. Install both tapes along the paired opening marks and secure the lower stop. Check the waist opens completely.',
      'Skirt',
    );
    step(
      op.skirtBand,
      'Stitch the waistband to the skirt waist, matching section marks. Leave the extension beyond the zipper opening. Fold the band lengthwise and sew its ends, then turn it right side out. Turn the free edge inward and topstitch over the attachment seam. Add a buttonhole and matching button to the extension.',
      'Skirt',
      'Waistband',
    );
    step(
      op.skirtHem,
      'Hang the skirt for at least 24 hours so diagonal grain can settle. Level the hem on the wearer, press the marked hem depth up and stitch.',
      'Skirt',
    );
  } else {
    const slit = pieces.find((p) => p.name === 'Back opening binding');
    step(
      op.shoulder,
      'Join each front shoulder to the back shoulder, matching the outer endpoints. Secure the shoulder seams with knit stay tape if desired.',
      'Front',
      'Back',
    );
    step(
      op.sleeve,
      'Set each sleeve into its open armhole. Match the labelled front and back marks and the changeover at the shoulder. Sew from one underarm to the other.',
      'Front',
      'Back',
      'Sleeve',
    );
    step(
      op.side,
      'Fold the sleeve and body right sides together. Match underarm junctions and sew the sleeve seam and body side seam on each side.',
      'Front',
      'Back',
      'Sleeve',
    );
    if (slit)
      step(
        op.keyhole,
        `While the back is opened out, staystitch a narrow V around the marked ${Math.round(Math.hypot(slit.verticesMm[1].x - slit.verticesMm[0].x, slit.verticesMm[1].y - slit.verticesMm[0].y) / 2)} mm centre-back slit. Slash down the centre to just short of the V point. Spread the two sides into a straight line, join one long binding edge to them, then wrap the other edge over the seam and topstitch. Fold the bound slit closed and secure the point.`,
        'Back',
        'Back opening binding',
      );
    step(
      op.neck,
      slit
        ? 'Turn the short neckband ends under at the back slit. Fold the band lengthwise and join its long edges to the neckline, distributing the marked stretch ratio. Sew a thread loop at one end and a small button opposite. Undo the button to pull on the top.'
        : 'Join the short neckband ends into a ring. Fold it lengthwise and divide it and the neckline into matching intervals. Sew the band on while stretching the band between marks. Keep the body fabric relaxed.',
      'Front',
      'Back',
      'Neckband',
    );
    if (id === 'sven')
      step(
        op.band,
        'Join the short ends of each rib trim into a ring. Fold it lengthwise, match its marks to the relevant opening, and stretch the trim only to meet the sleeve or body. Stitch both layers and finish the allowance.',
        'Front',
        'Back',
        'Sleeve',
        'Waistband',
        'Cuff',
      );
    else
      step(
        op.hem,
        'Turn the lower body and sleeve hems to the marked depth and stitch using a stretch-compatible stitch. Check the neckline, sleeves and garment length on the wearer.',
        'Front',
        'Back',
        'Sleeve',
      );
  }
  return steps;
}
