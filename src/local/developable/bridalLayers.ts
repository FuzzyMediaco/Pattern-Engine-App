import type { GarmentPlan } from '../../ai/garmentPlan';
import type { PatternPiece } from '../../types/pattern';
import { GraphBuilder, line, rim } from '../graphBuilder';
import type { Design } from './design';
import { sampleGeometry } from './geometry';
import { distance3, type Row, type V3 } from './panelStrip';

const mix = (a: V3, b: V3, t: number) =>
  a.map((n, k) => n + (b[k] - n) * t) as V3;
const straps = [
  { front: 0, back: 3, reverse: false },
  { front: 7, back: 4, reverse: true },
];
const strapWidth = 26;
const anchor = .73;
const part = (panel: string, edge: string) => ({panel, copy: 0, edge});
const hemStep = 'Finish the organza edges';
const gownHemStep = 'Level and hem the gown';
const necklineStep = 'Bind the top edge of the gown';
const strapEdgeStep = 'Bind the sides of both straps';
const strapStep = 'Secure the straps at the marked neckline';
const attachStep = 'Mount the overskirt at the waist';
const quarterNames = ['Left front', 'Left back', 'Right back', 'Right front'];
const key = (q: number) => 'overskirt' + (q + 1);
const gore = (i: number) => 'gore' + (i + 1);
const stepPieces = (n: number) => Array.from({length:n}, (_, i) => gore(i));

export function shoulderRows(start: Row, end: Row, length: number) {
  // Sample the arc over the shoulder. The two terminal chords become
  // measured attachments on a bound neckline or separate narrow gores.
  return Array.from({length: 9}, (_, k):Row => {
    if (k === 0) return start;
    if (k === 8) return end;
    const angle = Math.PI * k / 8, blend = (1 - Math.cos(angle)) / 2;
    return start.map((front, j): V3 => {
      const [x, y, z] = mix(front, end[j], blend);
      return [x, y + (length - y) * Math.sin(angle), z];
    }) as Row;
  });
}

/** Attach narrow shoulder supports to an interior interval of a wide
 * neckline edge. The body no longer needs a full-height strip per strap. */
export function addPrincessStraps(design: Design, top: V3[], length: number) {
  for (const [i, {front, back, reverse}] of straps.entries()) {
    const support = (n: number, flip: boolean): Row => {
      const first = top[n], last = top[(n + 1) % top.length];
      const a = flip ? last : first, b = flip ? first : last;
      const half = strapWidth / (2 * distance3(a, b));
      if (anchor + half >= 1) throw Error('The upper front is too narrow to support this shoulder strap.');
      return [mix(a, b, anchor - half), mix(a, b, anchor + half)];
    };
    const rows = shoulderRows(support(front, reverse), support(back, !reverse), length);
    const id = 'strap' + (i + 1);
    const n = rows.length;
    design.panels.push({id, quantity: 1, material:'Main', label:(i ? 'Right' : 'Left') + ' shoulder strap',
      form:{kind:'developed-strip', rows, groups:[
        {id:'outer',start:1,end:n}, {id:'inner',start:n+1,end:2*n},
      ]}});
    for (const side of ['outer','inner'])
      design.finishes.push({edge:part(id,side),treatment:'bind',allowanceMm:6});
  }
}

/** Four developed panels use exactly the same waist chords as the gown.
 * Radial seams share their two 3D endpoints, including on sloping hems.
 * The centre back remains open so the invisible zipper stays accessible. */
export function addOverskirt(design: Design, rings: V3[][], style: NonNullable<GarmentPlan['overskirt']>) {
  const waist = rings[3], n = waist.length, subdivisions = 24 / n;
  const {dropMm, ridgeMm, peaks, phase} = style;
  if (dropMm > waist[0][1] + 1e-6)
    throw Error('The overlay would trail below the dress. Shorten its waist-to-hem drop or lengthen the dress.');
  if (dropMm - ridgeMm < 100)
    throw Error('Leave at least 100 mm from the waist to the highest point of the overlay.');
  // Fit a cone outside every hip, knee and hem section. This checks each
  // axis independently against the cloth below, including the widest sweep.
  function flare(axis: 0|2) {
    const w = Math.max(...waist.map(p => Math.abs(p[axis])));
    return Math.max(.20 / w, ...rings.slice(0,3).map(r => {
      const lower = Math.max(...r.map(p => Math.abs(p[axis])));
      return (lower + 14 - w) / (w * (waist[0][1] - r[0][1]));
    }));
  }
  const dx = flare(0), dz = flare(2);
  // Put each high and low point on a real marked rail. Sampling a smooth
  // wave at a half-rail offset creates pairs of equal-height corners (tabs).
  // Interpolate between alternating registered corners so the drawn hem and
  // the profile on the assembled skirt have the same number of peaks.
  const turns=Array.from({length:peaks*2},(_,j)=>{
    const index=((Math.round((j/2-phase)*24/peaks)%24)+24)%24;
    const height=(j%2?-1:1)+.21*Math.sin(index*Math.PI/12-.4);
    return {index,height};
  }).sort((a,b)=>a.index-b.index);
  const stations = Array.from({length:24}, (_, i) => {
    const side = Math.floor(i / subdivisions);
    const p = mix(waist[side], waist[(side + 1) % n], i / subdivisions - side);
    const start=turns.filter(t=>t.index<=i).at(-1)??turns.at(-1)!;
    const end=turns.find(t=>t.index>i)??turns[0];
    const along=((i-start.index+24)%24)/((end.index-start.index+24)%24);
    const crest=start.height+(end.height-start.height)*along;
    return {p, crest};
  });
  const lo = Math.min(...stations.map(v => v.crest)), hi = Math.max(...stations.map(v => v.crest));
  const rails: Row[] = stations.map(({p, crest}) => {
    const amount = dropMm - ridgeMm * (crest - lo) / (hi - lo);
    return [p, [p[0] * (1 + amount * dx), p[1] - amount, p[2] * (1 + amount * dz)]];
  });
  for (const [q, label] of quarterNames.entries()) {
    const rows = Array.from({length:7}, (_, j) => rails[(6 * q + j) % rails.length]);
    design.panels.push({id:key(q), label:label + ' organza overskirt', quantity:1,
      material:'Contrast', form:{kind:'developed-strip',rows}});
  }
  for (const [q, next, side] of [[3,0,'centre front'], [0,1,'left side'], [2,3,'right side']] as const) {
    design.joins.push({a:part(key(q),'crown'), b:part(key(next),'base'), mode:'match',
      orientation:'opposite', registerEnds:true,
      instruction:'Join the '+side+' of the organza layer. Match the waist ends first, then the hem and printed notches, right sides together. Sew on the marked line. Trim and overcast the allowances together. Press to one side with a cool iron. Keep the two centre-back edges free.'});
  }
}

export function layerMaterials(pieces: PatternPiece[]) {
  for (const piece of pieces.filter(p => /^overskirt\d+$/.test(p.pieceKey))) {
    // The first radial seam starts on the horizontal axis of the
    // development. Orient the grain along the central waist-to-hem
    // generator of each quarter instead of across the skirt.
    const waist = piece.geometry!.edges.find(e=>e.id==='left3')!.to;
    const hem = piece.geometry!.edges.find(e=>e.id==='right2')!.to;
    const at=(t:number)=>({x:waist.x+(hem.x-waist.x)*t, y:waist.y+(hem.y-waist.y)*t});
    piece.grainlineStart=at(.22);
    piece.grainlineEnd=at(.78);
    piece.materialGroup = 'Organza';
    piece.materialSpec = 'Lightweight stable organza, cut in one layer with the face up';
    piece.sewingNotes = 'Stabilize the waist before moving the piece. Mark the matching waist numbers and all hem points with thread.';
  }
}

export function princessFinish(f:Design['finishes'][number]) {
  return f.treatment==='hem' ? gownHemStep : f.edge.panel.startsWith('strap') ? strapEdgeStep : necklineStep;
}

export function layerSteps(plan: GarmentPlan, allowance: number, step: (title:string,text:string,keys:string[])=>void) {
  if (plan.paneling === 'princess') {
    step(necklineStep, 'With the zip open, bind the entire top edge from one zip tape to the other. Place the bias tape right sides together, stitch on the 6 mm line, wrap to the inside and slipstitch. Preserve the marked strap positions.',stepPieces(8));
    step(strapEdgeStep, 'Bind both long edges of each strap using the same 6 mm seam. Keep the strap ends free to extend under the neckline. Mark the front and back at the printed short edges.', ['strap1','strap2']);
    step(strapStep, 'Lay each strap end behind its matching bound edge. Match the printed endpoints, with the front end on the front and no twists. Baste in place and test on the wearer. Stitch across the bound neckline twice, catching the strap. Finish the strap ends inside.',
      ['strap1', 'strap2', ...straps.flatMap(s => [gore(s.front), gore(s.back)])]);
    step(gownHemStep, 'Hang the gown overnight before leveling the hem on the wearer. Press 6 mm to the wrong side, then another 12 mm on the printed hemline. Ease in the fullness and slipstitch without catching the front of the dress.',stepPieces(8));
  }
  if (!plan.overskirt) return;
  const labels = quarterNames.map((_, i) => key(i));
  step(hemStep, 'Staystitch just inside the waist allowance. Hang the organza overnight. Preserve the marked peaks. At each open back edge and along the shaped hem turn 3 mm twice to the wrong side. Clip to the stitching at inward corners, miter the points and edgestitch. Test on a scrap first.', labels);
  step(attachStep, 'Stabilize the organza waist with narrow stay tape from one back opening to the other. Turn the '+allowance+' mm waist allowance under along the stitch line. Match every numbered W mark to the corresponding waist line on the outside of the slip. Hand baste, then edgestitch the folded waist to the gown. Stop clear of both zipper tapes. Open and close the zip and check movement before securing the ends.',
    [...labels,...stepPieces(plan.paneling === 'princess' ? 8 : 12)]);
}

export function declareLayers(g: GraphBuilder, plan: GarmentPlan, waistMm: number) {
  const edge = (name:string, segment:string) => {
    const range = sampleGeometry(g.p(name).geometry!).ranges.get(segment);
    if (!range) throw Error('Missing attachment edge on '+name);
    return rim(name, 0, range.start, range.end);
  };
  if (plan.paneling === 'princess') {
    for (const [i, {front,back,reverse}] of straps.entries()) {
      const strap = 'strap' + (i + 1);
      for (const [n, end, flip] of [[front,'base',reverse],[back,'crown',!reverse]] as const) {
        const at = edge(gore(n), 'crown');
        const half = strapWidth / (2 * g.length(at));
        const center = flip ? anchor : 1 - anchor;
        const start = g.index(at,center - half), finish = g.index(at,center + half);
        g.join('Strap ' + (i + 1) + (end === 'base' ? ' front' : ' back'), edge(strap,end),
          rim(gore(n),0,start,finish), strapStep, {
            orientation:reverse ? 'same':'opposite', overlay:'b', mechanics:'match', registerEnds:true,
          });
      }
    }
  }
  if (!plan.overskirt) return;
  const count = plan.paneling === 'princess' ? 8 : 12, sub = 24 / count;
  const terms = [];
  for (let q=0; q<4; q++) {
    const id=key(q);
    if (g.p(id).materialGroup !== 'Organza') g.block('Cut the overskirt from its own organza layer.');
    for (let k=0; k<count/4; k++) {
      const index = q * count/4 + k;
      const host = g.p(gore(index));
      const root = edge(id, 'left' + (k*sub+sub-1));
      const end = edge(id, 'left' + (k*sub));
      const band = rim(id,0,root.start,end.end);
      const coords = ['left3','right2'].map(name => host.geometry!.edges.find(e => e.id===name)!.to);
      g.join('W' + (index+1), band, line(host.pieceKey,0,coords), attachStep, {
        orientation:'opposite',overlay:'b',mechanics:'match',registerEnds:true,
      });
      terms.push({ref:band});
    }
    g.finish(rim(id,0,edge(id,'right0').start,edge(id,'right5').end),'hem','Shaped organza hem',hemStep,6);
    if (q===1 || q===2) g.finish(edge(id,q===1?'crown':'base'),'finish','Open centre back',hemStep,6);
  }
  g.dimension('Organza waist before attachment',waistMm,terms);
}
