import { construct } from '../../src/atelier/construct';
import type { Concept } from '../../src/atelier/contract';
import { draftLocalPattern } from '../../src/local/construction';
import type { ProgramTool } from '../../src/engineering/program';

// Synthetic construction brief. The compiler is given the design function,
// never the reference arc length. The independent midpoint integral below
// is only used by tests, never to size the strip or zipper.
export function referenceSpan(dipMm: number,chord=170) {
  let length = 0;
  const n = 16384;
  for (let i = 0; i < n; ++i)
    length += Math.hypot(chord, dipMm * Math.PI * Math.sin(2 * Math.PI * (i + .5) / n)) / n;
  return length;
}

export function unnamedStudy(dipMm = 32, hingeMm?: number): Concept {
  return {
    title: 'Study', material: 'canvas', color: '#563921', width: 240, height: 140, depth: 45,
    operations: [{ op: 'cotton-lining', mm: null }],
    tool: {
      method: 'program', lets: { dipMm, margin:35, chord:'width-2*margin', span:'walk(face.dip)' },
      panels: [
        {
          id: 'face', form: 'path', copies: 2, mirror: true, start: [0, 0],
          path: [
            { op: 'line', id: 'lead', to: ['margin', 0] },
            { op: 'parametric', id: 'dip', steps: 16, x: 'margin+chord*t', y: 'dipMm*(1-cos(2*pi*t))/2',
              dx:'chord', dy: 'dipMm*pi*sin(2*pi*t)' },
            { op: 'line', id: 'trail', to: ['width', 0] },
            { op: 'line', id: 'right', to: ['width', 'height'] },
            { op: 'line', id: 'bottom', to: [0, 'height'] },
            { op: 'line', id: 'left', to: [0, 0] },
          ],
        },
        { id: 'band', form: 'band', profile: 'face', size: ['depth'] },
      ],
      joins: [
        { a: 'band.seamStart', b: 'band.seamEnd' },
        { a: 'face.1.all', b: 'band.near', notches: [{ id: 'center', at: 'margin+span/2' }], toleranceMm: 0.5 },
        { a: 'face.2.all', b: 'band.far', notches: [{ id: 'center', at: 'margin+span/2' }], toleranceMm: 0.5 },
      ],
      features: [{ kind: 'zip', panel: 'band', lengthMm: 'span', centerMm: 'walk(band.near)-margin-span/2',
        ...(hingeMm === undefined ? {} : { hingeMm }) }],
    },
  };
}

// Same geometry as above, supplied as data to a blank compiler. The outer
// method requests a nested strip for the measured profile. Neither has
// access to an example name, a saved block or the numerical integral.
export function authoredStudy(dipMm=32, hingeMm?:number, mirrored=false):ProgramTool {
  const {panels:[face],joins}=unnamedStudy().tool as ProgramTool;
  return {
    method:'program',panels:[],
    methods:[
      {
        op:'define_method',id:'wrapRail',version:1,
        inputs:{profile:'panel',thickness:'mm',margin:'mm'},effects:['cut','join','feature'],
        preconditions:[{id:'depthClear',actual:'thickness',target:36,unit:'mm',relation:'atLeast',tolerance:.01}],
        body:{
          lets:{span:'walk(profile.dip)'},
          panels:[{id:'band',form:'band',profile:'profile',size:['thickness']}],
          features:[
            {kind:'lining',panel:'profile',fabric:'cotton'},
            {kind:'lining',panel:'band',fabric:'cotton'},
            {kind:'zip',panel:'band',lengthMm:'span',centerMm:'walk(band.near)-margin-span/2',
              ...(hingeMm!==undefined && {hingeMm})},
          ],
          joins:joins!.map(j=>({...j,a:j.a.replace('face.','profile.')})),
        },
        checks:[{id:'match',actual:'walk(band.near)',target:'walk(profile.all)',tolerance:.01,unit:'mm'}],
      },
      {
        op:'define_method',id:'make',version:2,
        inputs:{dipMm:'mm',margin:'mm'},effects:['cut','join','feature'],
        preconditions:[{id:'marginClear',actual:'width-2*margin',target:55,unit:'mm',relation:'atLeast',tolerance:.01}],
        body:{
          lets:{chord:'width-2*margin'},
          panels:[{...face,...(mirrored&&{transforms:[{op:'mirror' as const,a:['width/2',0] as [string,number],
            b:['width/2','height'] as [string,string]}]})}],
          calls:[{op:'apply_method',id:'wrapRail',as:'r',targets:{profile:'face'},
            values:{thickness:{unit:'mm',value:'depth'},margin:{unit:'mm',value:mirrored?'walk(face.left:trail)':'margin'}}}],
        },
        checks:[{id:'depthMatch',actual:'walk(r_band.seamStart)',target:'depth',unit:'mm',tolerance:.001}],
      },
    ],
    calls:[{op:'apply_method',id:'make',as:'one',targets:{},
      values:{dipMm:{unit:'mm',value:dipMm},margin:{unit:'mm',value:35}}}],
  };
}

export function unnamedDraft(dipMm = 32, hingeMm?: number) {
  const { spec } = construct(unnamedStudy(dipMm, hingeMm), {
    units: 'mm', source: 'prompt', request: 'Add a cotton lining', locks: {}, allowance: 8,
  });
  return draftLocalPattern(spec);
}
