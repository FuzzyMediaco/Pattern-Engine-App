import type { ComponentForm, ComponentPanel, Design } from './design';
import { fittedSkirt } from './fit';
import { branchDesign, loftDesign } from './loftDesign';
import { pt } from './geometry';

export const formNames: Record<ComponentForm['kind'], string> = {
  'developed-strip':'Developed surface strip', panel: 'Flat or rounded panel', circle: 'Circular cap', ellipse: 'Elliptical panel',
  frustum: 'Cylinder or tapered tube', band: 'Wall fitted to a panel perimeter', gore: 'Ellipsoid gores', outline: 'Custom outline',
  'swept-appendage': 'Curved tapered limb',
  'loft-sheet': 'Developed side panel', 'loft-cap': 'Developed cross-section cap', 'fitted-panel': 'Shaped panel with waist dart',
};

export function defaultForm(kind: ComponentForm['kind']): ComponentForm {
  switch (kind) {
    case 'developed-strip': return {kind,rows:[[[0,0,0],[100,0,0]],[[0,100,0],[90,100,25]]]};
    case 'panel': return { kind, width: 220, height: 160, corner: 12 };
    case 'ellipse': return { kind, width: 220, height: 160 };
    case 'circle': return { kind, diameter: 180 };
    case 'frustum': return { kind, largeDiameter: 240, smallDiameter: 180, axialLength: 260 };
    case 'swept-appendage': return {kind,reach:175,mouth:40,tipWidth:13,curlDegrees:55};
    case 'gore': return { kind, diameter: 200, height: 280, panels: 6 };
    case 'fitted-panel': return {kind,finishedWaist:195,finishedHip:252,hem:252,length:620,hipDrop:190,dartIntake:28,dartDepth:100,opening:200};
    case 'loft-sheet': return { kind, target: 'body', sector: 0 };
    case 'loft-cap': return { kind, target: 'body', end: 'top' };
    case 'band': return { kind, profile: 'profile', depth: 70 };
    case 'outline': return { kind, geometry: {
      version: 1, start: pt(0, 0),
      edges: [
        { id: 'top', kind: 'line', to: pt(170, 0) },
        { id: 'curve', kind: 'quadratic', control: pt(235, 92), to: pt(165, 180) },
        { id: 'base', kind: 'line', to: pt(4, 165) },
        { id: 'left', kind: 'line', to: pt(0, 0) },
      ],
    } };
  }
}

export const starterNames = { cover: 'Tapered cover', pod: 'Stuffed ellipsoid', box: 'Fitted rounded cover', flat: 'Single bound panel', loft: 'Measured cross-section cover', stuffed: 'Measured cross-section plush', fitted: 'Fitted skirt with invisible zipper', creature: 'Branched stuffed creature' };
export type Starter = keyof typeof starterNames;
export function starterDesign(kind: Starter): Design {
  if (kind === 'creature') return branchDesign();
  if (kind === 'fitted') return fittedSkirt({bodyWaist:760,bodyHip:980,waistEase:20,hipEase:50,length:620,hipDrop:190,zipper:200,confirmed:false});
  if (kind === 'loft' || kind === 'stuffed') return loftDesign(undefined, kind === 'stuffed');
  if (kind === 'cover') {
    const wall: ComponentPanel = { id: 'wall', label: 'Tapered wall', material: 'Main', quantity: 1, form: defaultForm('frustum') };
    const lid: ComponentPanel = { id: 'cap', label: 'Round cap', material: 'Contrast', quantity: 1, form: defaultForm('circle') };
    return {
      version: 1,
      panels: [wall, lid],
      joins: [
        { a: { panel: 'wall', copy: 0, edge: 'seamEnd' }, b: { panel: 'wall', copy: 0, edge: 'seamStart' }, orientation: 'opposite', mode: 'match' },
        { a: { panel: 'wall', copy: 0, edge: 'smallRimA' }, b: { panel: 'cap', copy: 0, edge: 'firstHalf' }, orientation: 'opposite', mode: 'match' },
        { a: { panel: 'wall', copy: 0, edge: 'smallRimB' }, b: { panel: 'cap', copy: 0, edge: 'secondHalf' }, orientation: 'opposite', mode: 'match' },
      ],
      finishes: ['largeRimA', 'largeRimB'].map(edge => ({ edge: { panel: 'wall', copy: 0, edge }, treatment: 'open' })),
    };
  }
  if (kind === 'box') {
    const edges = ['top', 'topRight', 'right', 'bottomRight', 'bottom', 'bottomLeft', 'left', 'topLeft'];
    return {
      version: 1,
      panels: [
        { id: 'profile', label: 'Rounded face', quantity: 1, material: 'Main', form: defaultForm('panel') },
        { id: 'wall', label: 'Fitted wall', quantity: 1, material: 'Main', form: defaultForm('band') },
      ],
      joins: [
        { a: { panel: 'wall', copy: 0, edge: 'seamEnd' }, b: { panel: 'wall', copy: 0, edge: 'seamStart' }, orientation: 'opposite', mode: 'match' },
        ...edges.map((edge): Design['joins'][number] => ({
          a: { panel: 'profile', copy: 0, edge }, b: { panel: 'wall', copy: 0, edge: 'near-' + edge },
          orientation: 'opposite', mode: 'match',
        })),
      ],
      finishes: edges.map(edge => ({ edge: { panel: 'wall', copy: 0, edge: 'far-' + edge }, treatment: 'open' })),
    };
  }
  if (kind === 'pod') return {
    version: 1,
    panels: [{ id: 'gore', label: 'Shell gore', material: 'Main', quantity: 6, form: defaultForm('gore') }],
    finishes: [],
    joins: Array.from({ length: 6 }, (_, i) => ({
      a: { panel: 'gore', copy: i, edge: 'right' },
      b: { panel: 'gore', copy: (i + 1) % 6, edge: 'left' },
      orientation: 'opposite', mode: 'match', ...(i === 5 && { turningGapMm: 75 }),
    })),
  };
  return {
    version: 1,
    panels: [{ id: 'panel', label: 'Flat panel', material: 'Main', quantity: 1, form: defaultForm('panel') }],
    joins: [],
    finishes: ['top', 'topRight', 'right', 'bottomRight', 'bottom', 'bottomLeft', 'left', 'topLeft'].map(edge =>
      ({ edge: { panel: 'panel', copy: 0, edge }, treatment: 'finish' })),
  };
}
