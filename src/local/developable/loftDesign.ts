import type { Design, Endpoint } from './design';
import { exampleLoft, type Loft } from './loft';

export function loftDesign(loft = exampleLoft(), filled = false): Design {
  const id = (i: number) => loft.id + '-panel-' + (i+1);
  const cap = (end: 'top' | 'bottom') => loft.id + '-' + end;
  const port = (panel: string, edge: string): Endpoint => ({ panel, copy: 0, edge });
  const panels: Design['panels'] = Array.from({ length: loft.sides }, (_, i) => ({
    id: id(i), label: 'Side panel ' + (i+1), quantity: 1, material: 'Main',
    form: { kind: 'loft-sheet', target: loft.id, sector: i },
  }));
  panels.push({ id: cap('top'), label: 'Top cap', quantity: 1, material: 'Main',
    form: { kind: 'loft-cap', target: loft.id, end: 'top' } });
  if (filled) panels.push({ id: cap('bottom'), label: 'Bottom cap', quantity: 1, material: 'Main',
    form: { kind: 'loft-cap', target: loft.id, end: 'bottom' } });
  const joins: Design['joins'] = Array.from({ length: loft.sides }, (_, i) => ({
    a: port(id(i), 'right'), b: port(id((i+1)%loft.sides), 'left'), orientation: 'opposite', mode: 'match',
    ...(filled && i === loft.sides-1 ? { turningGapMm: 65 } : {}),
  }));
  for (const end of (filled ? ['top','bottom'] : ['top']) as ('top'|'bottom')[])
    for (let i = 0; i < loft.sides; i++)
      joins.push({ a: port(id(i),end), b: port(cap(end),'sector'+i), orientation: 'opposite', mode: 'match' });
  const finishes: Design['finishes'] = filled ? [] : panels.filter(p => p.form.kind === 'loft-sheet').map(p =>
    ({ edge: port(p.id,'bottom'), treatment: 'open' }));
  return { version: 1, lofts: [loft], panels, joins, finishes, ...(filled && { fill: 'loose-fiber' as const }) };
}

/** Install a pair of stuffed branches by reserving equal sub-intervals on
 * existing construction seams. The other seam spans remain joined. */
export function branchDesign(): Design {
  const body = loftDesign(exampleLoft(), true);
  const diameter = 65, endDiameter = 42;
  const spanMm = Math.PI*diameter/2;
  for (const [i, position] of [1,5].entries()) {
    const limb = 'limb-'+(i+1), cap = limb+'-end';
    const port = (panel:string,edge:string):Endpoint => ({panel,copy:0,edge});
    const connect = (a:Endpoint,b:Endpoint):Design['joins'][number] => ({a,b,orientation:'opposite',mode:'match'});
    const bodyJoin = body.joins.findIndex(j=>j.a.panel==='body-panel-'+(position+1) && j.a.edge==='right');
    const host = body.joins[bodyJoin];
    const slot = (end:Endpoint,part:'before'|'opening'|'after'):Endpoint => ({...end,window:{center:0.5,spanMm,part}});
    body.panels.push(
      {id:limb,label:'Tapered limb '+(i+1),quantity:1,material:'Contrast',
        form:{kind:'frustum',largeDiameter:diameter,smallDiameter:endDiameter,axialLength:125}},
      {id:cap,label:'Limb cap '+(i+1),quantity:1,material:'Contrast',form:{kind:'circle',diameter:endDiameter}},
    );
    body.joins.splice(bodyJoin,1,
      connect(port(limb,'seamEnd'),port(limb,'seamStart')),
      connect(port(limb,'smallRimA'),port(cap,'firstHalf')),
      connect(port(limb,'smallRimB'),port(cap,'secondHalf')),
      connect(slot(host.a,'before'),slot(host.b,'after')),
      connect(slot(host.a,'after'),slot(host.b,'before')),
      connect(slot(host.a,'opening'),port(limb,'largeRimA')),
      connect(slot(host.b,'opening'),port(limb,'largeRimB')),
    );
  }
  return body;
}
