import { z } from 'zod';
import type { Design, Endpoint } from './design';
import type { Appendage } from './appendage';
import { embroideryOnLoft } from './embroidery';
import { loftRing, type Loft } from './loft';
import { loftDesign } from './loftDesign';
import { formRanges } from './forms';
import { starterDesign } from './starters';

export const designIntentSchema = z.discriminatedUnion('kind', [
  z.object({
    version: z.literal(1), kind: z.literal('plush-shell'), subject: z.enum(['octopus', 'axolotl']),
    height: z.number().min(200).max(650), bodyWidth: z.number().min(130).max(900),
    bodyDepth: z.number().min(125).max(1400), head: z.enum(['rounded', 'elongated', 'oval']),
    armReach: z.number().min(65).max(700), curl: z.number().min(0).max(165),
    arms: z.number().int().min(4).max(10), contrast: z.boolean(),
    armFullness: z.number().min(.6).max(1.6).optional(),
    proportion: z.enum(['balanced', 'natural', 'spread']),
    heightConfirmed: z.boolean(),
  }).strict(),
  z.object({
    version: z.literal(1), kind: z.literal('padded-cover'),
    width: z.number().min(55).max(1100), length: z.number().min(55).max(1100),
    depth: z.number().min(22).max(450), padded: z.boolean(),
  }).strict(),
]);
export type DesignIntent = z.infer<typeof designIntentSchema>;
export type PlushIntent = Extract<DesignIntent, { kind: 'plush-shell' }>;

const port = (panel: string, edge: string): Endpoint => ({ panel, copy: 0, edge });
const seam = (a: Endpoint, b: Endpoint): Design['joins'][number] => ({ a, b, mode: 'match', orientation: 'opposite' });

function shell(intent: PlushIntent): Loft {
  const tall = intent.subject === 'octopus';
  const profile = intent.head === 'elongated'
    ? [.75, .86, .96, 1, .91, .64, .1]
    : intent.head === 'oval' ? [.82, .95, 1, .98, .81, .55, .1] : tall ? [.84, .94, 1, 1, .94, .76, .1] : [.77, .94, 1, .96, .86, .66, .1];
  const rounded = tall && intent.head === 'rounded';
  const heights = rounded ? [0,.13,.29,.46,.64,.80,.91,1] : [0,.16,.33,.51,.69,.86,1];
  const widths = rounded ? [.76,.90,.98,1,.95,.81,.60,.23] : profile;
  const sides = tall ? Math.max(7, intent.arms) : 10;
  return {
    id: 'body', sides,
    stations: heights.map((fraction, i) => ({
      height: fraction * intent.height, width: Math.max(20, widths[i] * intent.bodyWidth),
      depth: Math.max(20, widths[i] * intent.bodyDepth), across: 0,
      forward: (intent.head === 'elongated' ? .12 : tall ? .03 : .09) * intent.bodyDepth * fraction,
    })),
  };
}

export function attachLimb(design: Design, host: Design['joins'][number], sector: number, label: string, reach: number, curl: number, mouth: number, contrast: boolean, taper = Math.max(11, mouth * .32), center = .5, profile: Pick<Appendage,'shoulderMm'|'curlAtTip'|'straightLeadFraction'> & {curlPlane?:'flat'|'upright'} = {}) {
  const name = 'limb-' + (sector + 1);
  const top = name + '-top', under = name + '-under';
  const {curlPlane,...shaft}=profile;
  const form = { kind: 'swept-appendage' as const, reach, mouth, tipWidth: taper, curlDegrees: curl, ...shaft };
  const window = (e: Endpoint, part: NonNullable<Endpoint['window']>['part']): Endpoint => ({
    ...e, window: { part, center: e === host.a ? center : 1 - center, spanMm: mouth },
  });
  if(curlPlane==='upright') {
    const quarters=['dorsal-left','dorsal-right','ventral-left','ventral-right'] as const;
    for(const quarter of quarters) design.panels.push({
      id:name+'-'+quarter, label:label+' '+quarter.replace('-',' '), quantity:1,
      material:contrast&&quarter.startsWith('ventral')?'Contrast':'Main',
      form:{...form,curlDegrees:Math.abs(curl),quarter},
    });
    const [dl,dr,vl,vr]=quarters.map(q=>name+'-'+q);
    const pair=(a:string,b:string,edge:string)=>seam(port(a,edge),port(b,edge));
    return [
      pair(dl,dr,'flank'),pair(dl,dr,'tip'),pair(vl,vr,'flank'),pair(vl,vr,'tip'),
      pair(dl,vl,'mid'),pair(dr,vr,'mid'),
      seam(window(host.a,'first-quarter'),port(dl,'root')),
      seam(window(host.a,'second-quarter'),port(dr,'root')),
      seam(window(host.b,'second-quarter'),port(vl,'root')),
      seam(window(host.b,'first-quarter'),port(vr,'root')),
      seam(window(host.a,'before'),window(host.b,'after')),
      seam(window(host.a,'after'),window(host.b,'before')),
    ];
  }

  design.panels.push(
    { id: top, label: label + ' upper', quantity: 1, material: 'Main', form },
    { id: under, label: label + ' underside', quantity: 1, material: contrast ? 'Contrast' : 'Main',
      form: { ...form, curlDegrees: -curl } },
  );
  // Leave a reinforced join on either side of the aperture. Each cloth half
  // attaches to a different bank of the same opening and retains both marks.
  return [
    seam(port(top,'sideA'), port(under,'sideB')),
    seam(port(top,'tip'), port(under,'tip')),
    seam(port(top,'sideB'), port(under,'sideA')),
    seam(window(host.a,'opening'), port(top,'root')),
    seam(window(host.b,'opening'), port(under,'root')),
    seam(window(host.a,'before'), window(host.b,'after')),
    seam(window(host.a,'after'), window(host.b,'before')),
  ];
}

function stuffedDesign(intent: PlushIntent): Design {
  const loft = shell(intent);
  const result = loftDesign(loft, true);
  const tall = intent.subject === 'octopus';
  if (tall && loft.sides >= 8) result.embroidery = [
    {id:'left-eye',label:'left eye',panel:'body-panel-2',triangle:6,anchor:[.15,.35],size:.65},
    {id:'right-eye',label:'right eye',panel:'body-panel-2',triangle:7,anchor:[.2,.15],size:.65},
    {id:'mouth',label:'smile',style:'arc',panel:'body-panel-2',triangle:5,anchor:[.20,.50],size:.65},
  ];
  if (result.embroidery) {
    const eyes = result.embroidery.slice(0,2);
    const radii = eyes.map(eye => {
      const {points} = embroideryOnLoft(loft,1,eye.triangle,eye.size,'circle',eye.anchor);
      return (points[0].x-points[12].x)/2;
    });
    const radius = Math.min(...radii);
    eyes.forEach((eye,i)=>eye.size*=radius/radii[i]);
  }
  const limbSectors = tall
    ? new Map(Array.from({ length: intent.arms }, (_, i) => [Math.floor(i * loft.sides / intent.arms), 'Arm ' + (i + 1)]))
    : new Map([[1,'Front left leg'],[3,'Rear left leg'],[6,'Rear right leg'],[8,'Front right leg'],[7,'Tail']]);
  const bottom = loftRing(loft, 0);
  const gap = result.joins.find(j => j.turningGapMm);
  if (gap) gap.turningGapMm = Math.max(65, Math.min(120, intent.height * .31));
  if (intent.contrast) result.panels.find(p => p.id === 'body-bottom')!.material = 'Contrast';
  const cap = result.joins.filter(j => j.a.edge === 'bottom');
  // Attach the arms to each bank while the body and underside can still
  // be handled separately, then close the narrow seams between limbs.
  const limbs = cap.flatMap((host, i) => {
    const label = limbSectors.get(i);
    if (!label) return [host];
    const a = bottom[i], b = bottom[(i + 1) % loft.sides];
    const available = Math.hypot(a[0]-b[0], a[2]-b[2]);
    const mouth = Math.min(available-26, intent.height * (tall ? .23 * (intent.armFullness ?? 1) : .18));
    if (mouth < 17) throw Error('The body is too narrow at a limb join. Increase the body dimensions or choose fewer arms.');
    const tail = label === 'Tail';
    const factor = tall ? (intent.proportion === 'balanced' ? .97 + .10 * Math.cos(i * Math.PI / 2) :
      .91 + .16 * Math.cos(i * Math.PI / 4)) : tail ? 1.8 : i % 2 ? .83 : 1;
    const turning = (tall ? 1 : (i % 2 ? 1 : -1)) * intent.curl * (tall ? 1 - .06 * (i % 3) : tail ? .7 : .4);
    return attachLimb(result, host, i, label, intent.armReach * factor, turning, mouth, intent.contrast, Math.max(11,mouth*(tall ? .40 : .32)), .5,
      tall ? {shoulderMm:Math.max(16,Math.min(200,mouth*1.40)), curlAtTip:true} : {});
  });
  result.joins = [...result.joins.filter(j => j.a.edge!=='bottom'), ...limbs];
  return result;
}

export function composeDesign(intent: DesignIntent): Design {
  if (intent.kind === 'plush-shell') return stuffedDesign(intent);
  const design = starterDesign('box');
  const face = design.panels[0];
  face.form = { kind: 'panel', width: intent.width, height: intent.length, corner: Math.min(18, Math.min(intent.width, intent.length) / 5) };
  design.panels[1].form = { kind: 'band', profile: face.id, depth: intent.depth };
  if (intent.padded) {
    const backing = 'top-padding';
    design.panels.push({ id:backing, label:'Top padding', form:face.form, quantity:1, material:'Interfacing' });
    design.joins.unshift(...Array.from(formRanges(face.form).keys(), edge => ({
      ...seam(port(backing,edge),port(face.id,edge)), orientation:'same' as const, overlay:true,
    })));
  }
  return design;
}
